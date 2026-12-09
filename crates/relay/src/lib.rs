pub mod api;
pub mod auth;
pub mod config;
pub mod db;
pub mod delivery;
pub mod error;
pub mod hub;
pub mod push;
pub mod store;
pub mod util;
pub mod validate;
mod worker;

use std::ops::Deref;
use std::sync::Arc;

use anyhow::{bail, Context, Result};
use axum::Router;
use sqlx::{AnyPool, Row};
use tokio::net::TcpListener;
use tokio::sync::Notify;
use tokio::task::JoinHandle;

pub use config::Config;
use hub::{Event, Hub};
use push::{Push, PushJob};
use store::NoteRow;
use validate::Validators;

pub const PROTOCOL: &str = "evo-pet/1";

pub struct Inner {
    pub db: AnyPool,
    pub config: Config,
    pub hub: Hub,
    pub validators: Validators,
    pub wake_deliveries: Notify,
    pub push: Push,
    pub http: reqwest::Client,
}

#[derive(Clone)]
pub struct AppState(Arc<Inner>);

impl Deref for AppState {
    type Target = Inner;

    fn deref(&self) -> &Inner {
        &self.0
    }
}

impl AppState {
    pub fn note_changed(&self, row: &NoteRow, created: bool, alert: bool) {
        let view = Box::new(row.view());
        self.hub.publish(
            &row.owner_id,
            Event::Note {
                seq: row.seq,
                note: view.clone(),
            },
        );
        self.push.send(PushJob::Note {
            owner_id: row.owner_id.clone(),
            view,
            created,
            alert,
        });
    }
}

pub struct Relay {
    pub state: AppState,
    tasks: Vec<JoinHandle<()>>,
}

impl Relay {
    pub async fn start(config: Config) -> Result<Self> {
        let db = db::connect(&config.database_url).await?;
        let http = reqwest::Client::builder()
            .timeout(config.delivery_timeout)
            .user_agent(concat!("evo-pet-relay/", env!("CARGO_PKG_VERSION")))
            .build()
            .context("building the HTTP client")?;
        let (push, push_rx) = Push::channel(&config)?;
        let state = AppState(Arc::new(Inner {
            db,
            config,
            hub: Hub::default(),
            validators: Validators::new(),
            wake_deliveries: Notify::new(),
            push,
            http,
        }));
        let mut tasks = vec![
            tokio::spawn(worker::run(state.clone())),
            tokio::spawn(delivery::run(state.clone())),
        ];
        if let Some(rx) = push_rx {
            tasks.extend(push::spawn(state.clone(), rx));
        }
        Ok(Self { state, tasks })
    }

    pub fn router(&self) -> Router {
        api::router(self.state.clone())
    }

    pub async fn serve(self, listener: TcpListener) -> Result<()> {
        let router = self.router();
        axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = tokio::signal::ctrl_c().await;
            })
            .await?;
        Ok(())
    }
}

impl Drop for Relay {
    fn drop(&mut self) {
        for task in &self.tasks {
            task.abort();
        }
    }
}

pub async fn create_owner(pool: &AnyPool, name: &str) -> Result<(String, String)> {
    let exists = sqlx::query("SELECT id FROM owners WHERE name = $1")
        .bind(name)
        .fetch_optional(pool)
        .await?;
    if exists.is_some() {
        bail!("an owner named {name} exists");
    }
    let id = util::random_id();
    sqlx::query("INSERT INTO owners (id, name, seq, created_at) VALUES ($1, $2, 0, $3)")
        .bind(&id)
        .bind(name)
        .bind(util::now_ms())
        .execute(pool)
        .await?;
    let created = store::create_source(pool, &id, "cli", "cli", None)
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    Ok((id, created.token))
}

pub async fn create_cli_token(pool: &AnyPool, owner: &str, name: &str) -> Result<String> {
    let row = sqlx::query("SELECT id FROM owners WHERE name = $1")
        .bind(owner)
        .fetch_optional(pool)
        .await?
        .with_context(|| format!("no owner named {owner}"))?;
    let id: String = row.try_get("id")?;
    let created = store::create_source(pool, &id, "cli", name, None)
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    Ok(created.token)
}
