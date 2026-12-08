use std::collections::HashSet;
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use evo_pet_protocol::{Answer, Kind, Note, StepStatus, StepUpdate};
use serde::Deserialize;
use sqlx::Row;

use super::body;
use crate::auth::Caller;
use crate::error::{ApiError, ApiResult};
use crate::store::{
    self, bump_seq, load_note, save_note, Closed, NewDelivery, NoteRow, NoteView, ANSWERED, CLOSED,
    DONE, OPEN, SNOOZED,
};
use crate::util::{now_ms, parse_rfc3339};
use crate::validate::{check_visual_size, parse_json, typed};
use crate::AppState;

const CLOSE_REASONS: &[&str] = &["answered_elsewhere", "expired", "cancelled", "closed"];

fn check_note(note: &Note) -> ApiResult<()> {
    let mut problems = Vec::new();
    if let Some(options) = &note.options {
        let mut seen = HashSet::new();
        for o in options {
            if !seen.insert(o.id.as_str()) {
                problems.push(format!("/options: option id {} appears twice", o.id));
            }
        }
        if let Some(rec) = &note.recommended {
            if !seen.contains(rec.as_str()) {
                problems.push(format!("/recommended: {rec} is not the id of an option"));
            }
        }
    }
    if let Some(steps) = &note.steps {
        let mut seen = HashSet::new();
        for s in steps {
            if !seen.insert(s.id.as_str()) {
                problems.push(format!("/steps: step id {} appears twice", s.id));
            }
        }
    }
    if let Some(due) = &note.due {
        if parse_rfc3339(due).is_none() {
            problems.push(format!("/due: {due} is not an RFC 3339 date-time"));
        }
    }
    if problems.is_empty() {
        Ok(())
    } else {
        Err(ApiError::Invalid(problems))
    }
}

pub(crate) fn schedule_auto_done(row: &mut NoteRow, now: i64, delay: Duration) {
    let all_done = row.note.kind == Kind::Step
        && row.note.steps.as_ref().is_some_and(|steps| {
            !steps.is_empty()
                && steps
                    .iter()
                    .all(|s| matches!(s.status, StepStatus::Done | StepStatus::Skipped))
        });
    if all_done && !row.is_finished() {
        if row.auto_done_at.is_none() {
            row.auto_done_at = Some(now + delay.as_millis() as i64);
        }
    } else {
        row.auto_done_at = None;
    }
}

async fn source_name(conn: &mut sqlx::AnyConnection, source_id: &str) -> ApiResult<Option<String>> {
    let row = sqlx::query("SELECT name FROM sources WHERE id = $1")
        .bind(source_id)
        .fetch_optional(&mut *conn)
        .await?;
    Ok(row.map(|r| r.try_get("name")).transpose()?)
}

pub async fn post_note(
    State(s): State<AppState>,
    caller: Caller,
    bytes: Bytes,
) -> ApiResult<(StatusCode, Json<NoteView>)> {
    let (owner, source) = caller.sender()?;
    let value = parse_json(&bytes)?;
    check_visual_size(&value)?;
    let note: Note = typed(&s.validators.note, value)?;
    check_note(&note)?;
    let now = now_ms();
    let mut tx = s.db.begin().await?;
    let seq = bump_seq(&mut tx, owner).await?;
    let existing = load_note(&mut tx, owner, &note.key).await?;
    let created = existing.is_none();
    let mut alert = created;
    let mut row = match existing {
        Some(mut row) => {
            if row.source_id.as_deref() != Some(source) {
                return Err(ApiError::Conflict(format!(
                    "note {} belongs to another source",
                    note.key
                )));
            }
            let was_urgent = row.note.urgent == Some(true);
            if let Some(steps) = &note.steps {
                row.step_details
                    .retain(|id, _| steps.iter().any(|step| &step.id == id));
            } else {
                row.step_details.clear();
            }
            if row.is_finished() {
                row.state = if row.answer.is_some() { ANSWERED } else { OPEN }.into();
                row.closed = None;
                alert = true;
            }
            if !was_urgent && note.urgent == Some(true) {
                alert = true;
            }
            row.note = note;
            row.seq = seq;
            row.updated_at = now;
            row
        }
        None => NoteRow {
            owner_id: owner.to_string(),
            key: note.key.clone(),
            source_id: Some(source.to_string()),
            source_name: source_name(&mut tx, source).await?,
            seq,
            state: OPEN.into(),
            note,
            snoozed_until: None,
            answer: None,
            closed: None,
            step_details: Default::default(),
            auto_done_at: None,
            reply_status: None,
            created_at: now,
            updated_at: now,
        },
    };
    schedule_auto_done(&mut row, now, s.config.step_done_delay);
    save_note(&mut tx, &row).await?;
    tx.commit().await?;
    s.note_changed(&row, created, alert);
    let status = if created {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    };
    Ok((status, Json(row.view())))
}

#[derive(Deserialize)]
pub struct ListQuery {
    #[serde(default)]
    since: i64,
    #[serde(default)]
    all: bool,
}

pub async fn list_notes(
    State(s): State<AppState>,
    caller: Caller,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<Vec<NoteView>>> {
    let owner = caller.owner_level()?;
    let rows = store::notes_since(&s.db, owner, q.since, q.all || q.since > 0).await?;
    Ok(Json(rows.iter().map(NoteRow::view).collect()))
}

fn may_read(caller: &Caller, row: &NoteRow) -> bool {
    match caller {
        Caller::Device { .. } | Caller::Cli { .. } => true,
        Caller::Source { source, .. } => row.source_id.as_deref() == Some(source),
    }
}

fn not_found(key: &str) -> ApiError {
    ApiError::NotFound(format!("no note {key}"))
}

pub async fn get_note(
    State(s): State<AppState>,
    caller: Caller,
    Path(key): Path<String>,
) -> ApiResult<Json<NoteView>> {
    let mut conn = s.db.acquire().await?;
    let row = load_note(&mut conn, caller.owner(), &key)
        .await?
        .filter(|row| may_read(&caller, row))
        .ok_or_else(|| not_found(&key))?;
    Ok(Json(row.view()))
}

pub async fn answer(
    State(s): State<AppState>,
    caller: Caller,
    Path(key): Path<String>,
    bytes: Bytes,
) -> ApiResult<Json<NoteView>> {
    let owner = caller.owner_level()?;
    let answer: Answer = typed(&s.validators.answer, parse_json(&bytes)?)?;
    if answer.key != key {
        return Err(ApiError::invalid(format!(
            "/key: the answer is for {} but was sent to note {key}",
            answer.key
        )));
    }
    if parse_rfc3339(&answer.answered_at).is_none() {
        return Err(ApiError::invalid("/answered_at: not an RFC 3339 date-time"));
    }
    let mut tx = s.db.begin().await?;
    let seq = bump_seq(&mut tx, owner).await?;
    let mut row = load_note(&mut tx, owner, &key)
        .await?
        .ok_or_else(|| not_found(&key))?;
    if let Some(previous) = &row.answer {
        if previous == &answer {
            return Ok(Json(row.view()));
        }
        return Err(ApiError::Conflict(format!(
            "note {key} is already answered"
        )));
    }
    if row.state == CLOSED {
        return Err(ApiError::Conflict(format!("note {key} is closed")));
    }
    if let Some(option) = &answer.option {
        let known = row
            .note
            .options
            .as_ref()
            .is_some_and(|options| options.iter().any(|o| &o.id == option));
        if !known {
            return Err(ApiError::invalid(format!(
                "/option: {option} is not an option of note {key}"
            )));
        }
    }
    if let (Some(reply), Some(source_id)) = (&row.note.reply, &row.source_id) {
        store::enqueue_delivery(
            &mut tx,
            NewDelivery {
                owner_id: owner,
                source_id,
                event: "answer",
                note_key: Some(&key),
                url: &reply.url,
                body: serde_json::to_string(&answer).expect("serializable"),
                seq,
            },
        )
        .await?;
        row.reply_status = Some("pending".into());
    }
    row.answer = Some(answer);
    row.state = ANSWERED.into();
    row.snoozed_until = None;
    row.auto_done_at = None;
    row.seq = seq;
    row.updated_at = now_ms();
    save_note(&mut tx, &row).await?;
    tx.commit().await?;
    s.wake_deliveries.notify_one();
    s.note_changed(&row, false, false);
    Ok(Json(row.view()))
}

async fn change_state(
    s: &AppState,
    owner: &str,
    key: &str,
    apply: impl FnOnce(&mut NoteRow) -> ApiResult<bool>,
) -> ApiResult<Json<NoteView>> {
    let mut tx = s.db.begin().await?;
    let seq = bump_seq(&mut tx, owner).await?;
    let mut row = load_note(&mut tx, owner, key)
        .await?
        .ok_or_else(|| not_found(key))?;
    if !apply(&mut row)? {
        return Ok(Json(row.view()));
    }
    row.seq = seq;
    row.updated_at = now_ms();
    save_note(&mut tx, &row).await?;
    tx.commit().await?;
    s.note_changed(&row, false, false);
    Ok(Json(row.view()))
}

#[derive(Deserialize)]
struct SnoozeBody {
    until: String,
}

pub async fn snooze(
    State(s): State<AppState>,
    caller: Caller,
    Path(key): Path<String>,
    bytes: Bytes,
) -> ApiResult<Json<NoteView>> {
    let owner = caller.owner_level()?;
    let b: SnoozeBody = body(&bytes)?;
    let until = parse_rfc3339(&b.until)
        .ok_or_else(|| ApiError::invalid("/until: not an RFC 3339 date-time"))?;
    if until <= now_ms() {
        return Err(ApiError::invalid("/until: must be in the future"));
    }
    change_state(&s, owner, &key, |row| {
        if row.state != OPEN && row.state != SNOOZED {
            return Err(ApiError::Conflict(format!(
                "note {key} is {} and cannot be snoozed",
                row.state
            )));
        }
        row.state = SNOOZED.into();
        row.snoozed_until = Some(until);
        Ok(true)
    })
    .await
}

pub async fn done(
    State(s): State<AppState>,
    caller: Caller,
    Path(key): Path<String>,
) -> ApiResult<Json<NoteView>> {
    let owner = caller.owner_level()?;
    change_state(&s, owner, &key, |row| match row.state.as_str() {
        DONE => Ok(false),
        CLOSED => Err(ApiError::Conflict(format!("note {key} is closed"))),
        _ => {
            row.state = DONE.into();
            row.snoozed_until = None;
            row.auto_done_at = None;
            Ok(true)
        }
    })
    .await
}

pub async fn reopen(
    State(s): State<AppState>,
    caller: Caller,
    Path(key): Path<String>,
) -> ApiResult<Json<NoteView>> {
    let owner = caller.owner_level()?;
    let delay = s.config.step_done_delay;
    change_state(&s, owner, &key, |row| match row.state.as_str() {
        DONE | SNOOZED => {
            row.state = if row.answer.is_some() { ANSWERED } else { OPEN }.into();
            row.snoozed_until = None;
            if row.answer.is_none() {
                schedule_auto_done(row, now_ms(), delay);
            }
            Ok(true)
        }
        OPEN | ANSWERED => Ok(false),
        _ => Err(ApiError::Conflict(format!("note {key} is closed"))),
    })
    .await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CloseBody {
    reason: String,
    #[serde(default)]
    text: Option<String>,
}

pub async fn close(
    State(s): State<AppState>,
    caller: Caller,
    Path(key): Path<String>,
    bytes: Bytes,
) -> ApiResult<Json<NoteView>> {
    let (owner, source) = caller.sender()?;
    let b: CloseBody = body(&bytes)?;
    if !CLOSE_REASONS.contains(&b.reason.as_str()) {
        return Err(ApiError::invalid(format!(
            "/reason: must be one of {}",
            CLOSE_REASONS.join(", ")
        )));
    }
    if b.text
        .as_ref()
        .is_some_and(|t| t.is_empty() || t.chars().count() > 500)
    {
        return Err(ApiError::invalid("/text: 1 to 500 characters"));
    }
    let closed = Closed {
        reason: b.reason,
        text: b.text,
    };
    change_state(&s, owner, &key, |row| {
        if row.source_id.as_deref() != Some(source) {
            return Err(not_found(&key));
        }
        if row.closed.as_ref() == Some(&closed) {
            return Ok(false);
        }
        row.state = CLOSED.into();
        row.closed = Some(closed);
        row.snoozed_until = None;
        row.auto_done_at = None;
        Ok(true)
    })
    .await
}

pub async fn patch_step(
    State(s): State<AppState>,
    caller: Caller,
    Path((key, step_id)): Path<(String, String)>,
    bytes: Bytes,
) -> ApiResult<Json<NoteView>> {
    let (owner, source) = caller.sender()?;
    let update: StepUpdate = typed(&s.validators.step_update, parse_json(&bytes)?)?;
    let mut tx = s.db.begin().await?;
    let seq = bump_seq(&mut tx, owner).await?;
    let mut row = load_note(&mut tx, owner, &key)
        .await?
        .filter(|row| row.source_id.as_deref() == Some(source))
        .ok_or_else(|| not_found(&key))?;
    let step = row
        .note
        .steps
        .as_mut()
        .and_then(|steps| steps.iter_mut().find(|st| st.id == step_id))
        .ok_or_else(|| ApiError::NotFound(format!("note {key} has no step {step_id}")))?;
    step.status = update.status;
    match update.detail {
        Some(detail) => {
            row.step_details.insert(step_id, detail);
        }
        None => {
            row.step_details.remove(&step_id);
        }
    }
    let now = now_ms();
    let mut alert = false;
    if update.status == StepStatus::Failed {
        if row.note.urgent != Some(true) {
            row.note.urgent = Some(true);
            alert = true;
        }
        if row.state == DONE {
            row.state = if row.answer.is_some() { ANSWERED } else { OPEN }.into();
            alert = true;
        }
    }
    schedule_auto_done(&mut row, now, s.config.step_done_delay);
    row.seq = seq;
    row.updated_at = now;
    save_note(&mut tx, &row).await?;
    tx.commit().await?;
    s.note_changed(&row, false, alert);
    Ok(Json(row.view()))
}
