use std::path::PathBuf;

use anyhow::{bail, Context};
use clap::ValueEnum;
use evo_pet_protocol::{Kind, Note, NoteOption, Reply, Size, Step, StepStatus};
use rand::Rng;

#[derive(Clone, Copy, ValueEnum)]
pub enum KindArg {
    Decide,
    Do,
    Fyi,
    Step,
    Visual,
}

#[derive(Clone, Copy, ValueEnum)]
pub enum SizeArg {
    Small,
    Medium,
    Large,
}

#[derive(clap::Args)]
pub struct Args {
    #[arg(long, value_enum, default_value = "fyi")]
    pub kind: KindArg,
    #[arg(long)]
    pub title: String,
    /// Same key as an earlier push updates that note in place (default: a new random key)
    #[arg(long)]
    pub key: Option<String>,
    #[arg(long, conflicts_with = "body_file")]
    pub body: Option<String>,
    /// Read the body from a file, or from stdin with "-"
    #[arg(long)]
    pub body_file: Option<PathBuf>,
    /// Read the HTML or SVG of a visual note from a file, or from stdin with "-"
    #[arg(long)]
    pub content_file: Option<PathBuf>,
    #[arg(long, value_enum)]
    pub size: Option<SizeArg>,
    #[arg(long)]
    pub source: Option<String>,
    #[arg(long)]
    pub link: Option<String>,
    #[arg(long)]
    pub urgent: bool,
    /// RFC 3339 time
    #[arg(long)]
    pub due: Option<String>,
    /// Answer choice as ID=LABEL; repeat for each
    #[arg(long = "option", value_name = "ID=LABEL")]
    pub options: Vec<String>,
    #[arg(long)]
    pub recommended: Option<String>,
    /// Step as ID=LABEL or ID=LABEL=STATUS (pending, running, done, failed, skipped); repeat for each
    #[arg(long = "step", value_name = "ID=LABEL[=STATUS]")]
    pub steps: Vec<String>,
    /// Where answers are posted, signed with the source secret
    #[arg(long)]
    pub reply_url: Option<String>,
}

fn read(path: &PathBuf) -> anyhow::Result<String> {
    if path.as_os_str() == "-" {
        let mut text = String::new();
        std::io::Read::read_to_string(&mut std::io::stdin(), &mut text)?;
        Ok(text)
    } else {
        std::fs::read_to_string(path).with_context(|| format!("reading {}", path.display()))
    }
}

pub fn parse_option(raw: &str) -> anyhow::Result<NoteOption> {
    match raw.split_once('=') {
        Some((id, label)) if !id.is_empty() && !label.is_empty() => Ok(NoteOption {
            id: id.into(),
            label: label.into(),
        }),
        _ => bail!("--option wants ID=LABEL, got {raw:?}"),
    }
}

pub fn parse_step(raw: &str) -> anyhow::Result<Step> {
    let mut parts = raw.splitn(3, '=');
    let (Some(id), Some(label)) = (parts.next(), parts.next()) else {
        bail!("--step wants ID=LABEL[=STATUS], got {raw:?}");
    };
    if id.is_empty() || label.is_empty() {
        bail!("--step wants ID=LABEL[=STATUS], got {raw:?}");
    }
    let status = match parts.next() {
        None => StepStatus::Pending,
        Some(s) => serde_json::from_value(serde_json::Value::String(s.into()))
            .with_context(|| format!("unknown step status {s:?}"))?,
    };
    Ok(Step {
        id: id.into(),
        label: label.into(),
        status,
    })
}

pub fn new_key() -> String {
    let n: u64 = rand::thread_rng().gen();
    format!("cli-{n:016x}")
}

pub fn build(args: Args) -> anyhow::Result<Note> {
    let body = match (args.body, &args.body_file) {
        (Some(body), _) => Some(body),
        (None, Some(path)) => Some(read(path)?),
        (None, None) => None,
    };
    let content = args.content_file.as_ref().map(read).transpose()?;
    let options = args
        .options
        .iter()
        .map(|o| parse_option(o))
        .collect::<anyhow::Result<Vec<_>>>()?;
    let steps = args
        .steps
        .iter()
        .map(|s| parse_step(s))
        .collect::<anyhow::Result<Vec<_>>>()?;
    Ok(Note {
        kind: match args.kind {
            KindArg::Decide => Kind::Decide,
            KindArg::Do => Kind::Do,
            KindArg::Fyi => Kind::Fyi,
            KindArg::Step => Kind::Step,
            KindArg::Visual => Kind::Visual,
        },
        key: args.key.unwrap_or_else(new_key),
        title: args.title,
        body,
        source: args.source,
        link: args.link,
        urgent: args.urgent.then_some(true),
        due: args.due,
        options: (!options.is_empty()).then_some(options),
        recommended: args.recommended,
        reply: args.reply_url.map(|url| Reply { url }),
        steps: (!steps.is_empty()).then_some(steps),
        content,
        size: args.size.map(|s| match s {
            SizeArg::Small => Size::Small,
            SizeArg::Medium => Size::Medium,
            SizeArg::Large => Size::Large,
        }),
    })
}
