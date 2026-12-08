use std::path::PathBuf;

use anyhow::{bail, Context};
use clap::Args;
use serde::Deserialize;

#[derive(Args, Default)]
pub struct Overrides {
    /// Relay URL (default: EVO_PET_URL or the config file)
    #[arg(long, global = true, env = "EVO_PET_URL")]
    pub url: Option<String>,
    /// Token (default: EVO_PET_TOKEN or the config file)
    #[arg(long, global = true, env = "EVO_PET_TOKEN", hide_env_values = true)]
    pub token: Option<String>,
    /// Config file (default: $XDG_CONFIG_HOME/evo-pet/config.json)
    #[arg(long, global = true, env = "EVO_PET_CONFIG")]
    pub config: Option<PathBuf>,
}

#[derive(Deserialize, Default)]
struct File {
    url: Option<String>,
    token: Option<String>,
}

pub struct Config {
    pub url: String,
    pub token: String,
}

pub fn default_path() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("evo-pet").join("config.json"))
}

fn read_file(path: &PathBuf, required: bool) -> anyhow::Result<File> {
    match std::fs::read_to_string(path) {
        Ok(text) => {
            serde_json::from_str(&text).with_context(|| format!("reading {}", path.display()))
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound && !required => Ok(File::default()),
        Err(err) => Err(err).with_context(|| format!("reading {}", path.display())),
    }
}

pub fn resolve(over: Overrides) -> anyhow::Result<Config> {
    let file = match (&over.config, default_path()) {
        (Some(path), _) => read_file(path, true)?,
        (None, Some(path)) => read_file(&path, false)?,
        (None, None) => File::default(),
    };
    let Some(url) = over.url.or(file.url) else {
        bail!(
            "no relay URL: set EVO_PET_URL, pass --url, or put {{\"url\": ...}} in the config file"
        );
    };
    let Some(token) = over.token.or(file.token) else {
        bail!("no token: set EVO_PET_TOKEN, pass --token, or put {{\"token\": ...}} in the config file");
    };
    Ok(Config {
        url: url.trim_end_matches('/').to_string(),
        token,
    })
}
