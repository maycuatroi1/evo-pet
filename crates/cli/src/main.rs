use std::process::ExitCode;

use clap::{Parser, Subcommand};
use evo_pet_cli::{client::Client, config, mcp, push};

#[derive(Parser)]
#[command(
    name = "evo-pet",
    version,
    about = "Leave a note on evo-pet from any machine"
)]
struct Cli {
    #[command(flatten)]
    conn: config::Overrides,
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Create a note, or update the note with the same key
    Push(Box<push::Args>),
    /// List notes
    List {
        /// Include Done and closed notes
        #[arg(long)]
        all: bool,
    },
    /// Serve MCP over stdio with the tools push_note and list_notes
    Mcp,
}

fn run(cli: Cli) -> anyhow::Result<()> {
    let client = Client::new(config::resolve(cli.conn)?);
    match cli.command {
        Command::Push(args) => {
            let note = push::build(*args)?;
            let (created, view) = client.push(&note)?;
            eprintln!(
                "{} {}",
                if created { "created" } else { "updated" },
                note.key
            );
            println!("{}", serde_json::to_string(&view)?);
        }
        Command::List { all } => println!(
            "{}",
            serde_json::to_string_pretty(&client.list(all, None)?)?
        ),
        Command::Mcp => mcp::serve(&client, std::io::stdin().lock(), std::io::stdout().lock())?,
    }
    Ok(())
}

fn main() -> ExitCode {
    match run(Cli::parse()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("evo-pet: {err:#}");
            ExitCode::FAILURE
        }
    }
}
