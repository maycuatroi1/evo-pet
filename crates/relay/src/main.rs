use std::env;

use anyhow::{bail, Context, Result};
use evo_pet_relay::{create_cli_token, create_owner, db, Config, Relay};
use tracing_subscriber::EnvFilter;

const USAGE: &str = "usage:
  evo-pet-relay [serve]                    run the relay
  evo-pet-relay owner add <name>           add an owner and print its first CLI token
  evo-pet-relay token cli <owner> <name>   print a new CLI token for an owner
  evo-pet-relay --version

configuration comes from EVO_PET_* environment variables; see crates/relay/README.md";

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        [] | ["serve"] => serve().await,
        ["owner", "add", name] => {
            let config = Config::from_env()?;
            let pool = db::connect(&config.database_url).await?;
            let (_, token) = create_owner(&pool, name).await?;
            println!("{token}");
            Ok(())
        }
        ["token", "cli", owner, name] => {
            let config = Config::from_env()?;
            let pool = db::connect(&config.database_url).await?;
            println!("{}", create_cli_token(&pool, owner, name).await?);
            Ok(())
        }
        ["--version"] | ["-V"] => {
            println!("evo-pet-relay {}", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        ["--help"] | ["-h"] | ["help"] => {
            println!("{USAGE}");
            Ok(())
        }
        _ => bail!("{USAGE}"),
    }
}

async fn serve() -> Result<()> {
    let config = Config::from_env()?;
    let bind = config.bind;
    let relay = Relay::start(config).await?;
    let listener = tokio::net::TcpListener::bind(bind)
        .await
        .with_context(|| format!("binding {bind}"))?;
    tracing::info!(%bind, "evo-pet-relay listening");
    relay.serve(listener).await
}
