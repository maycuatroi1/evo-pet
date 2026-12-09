use crate::error::ApiResult;
use crate::store::{self, bump_seq, load_note, save_note, DONE, OPEN, SNOOZED};
use crate::util::now_ms;
use crate::AppState;

pub async fn run(s: AppState) {
    let mut tick = tokio::time::interval(s.config.tick);
    loop {
        tick.tick().await;
        if let Err(e) = sweep(&s).await {
            tracing::warn!(error = %e, "note sweep failed");
        }
    }
}

async fn sweep(s: &AppState) -> ApiResult<()> {
    let now = now_ms();
    for (owner, key) in store::notes_due(&s.db, now).await? {
        let mut tx = s.db.begin().await?;
        let seq = bump_seq(&mut tx, &owner).await?;
        let Some(mut row) = load_note(&mut tx, &owner, &key).await? else {
            continue;
        };
        let mut changed = false;
        let mut woke = false;
        if row.auto_done_at.is_some_and(|at| at <= now) {
            row.auto_done_at = None;
            if !row.is_finished() {
                row.state = DONE.into();
                row.snoozed_until = None;
            }
            changed = true;
        }
        if row.state == SNOOZED && row.snoozed_until.is_some_and(|at| at <= now) {
            row.state = OPEN.into();
            row.snoozed_until = None;
            changed = true;
            woke = true;
        }
        if !changed {
            continue;
        }
        row.seq = seq;
        row.updated_at = now;
        save_note(&mut tx, &row).await?;
        tx.commit().await?;
        s.note_changed(&row, false, woke);
    }
    Ok(())
}
