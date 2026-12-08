use std::io::{BufRead, Write};

use evo_pet_protocol::Note;
use serde_json::{json, Value};

use crate::client::Client;
use crate::push::new_key;

const PROTOCOL_VERSION: &str = "2024-11-05";

fn tools() -> Value {
    json!([
        {
            "name": "push_note",
            "description": "Leave a note on the owner's evo-pet. The same key updates the note in place. \
                kind decide needs options; step needs steps; visual needs body (SVG) or content (HTML).",
            "inputSchema": {
                "type": "object",
                "required": ["kind", "title"],
                "properties": {
                    "kind": {"enum": ["decide", "do", "fyi", "step", "visual"]},
                    "key": {"type": "string", "description": "Stable id; reuse it to update the note. Generated when omitted."},
                    "title": {"type": "string"},
                    "body": {"type": "string"},
                    "source": {"type": "string"},
                    "link": {"type": "string"},
                    "urgent": {"type": "boolean"},
                    "due": {"type": "string", "description": "RFC 3339 time"},
                    "options": {"type": "array", "items": {"type": "object", "required": ["id", "label"],
                        "properties": {"id": {"type": "string"}, "label": {"type": "string"}}}},
                    "recommended": {"type": "string", "description": "id of one option"},
                    "reply": {"type": "object", "required": ["url"], "properties": {"url": {"type": "string"}}},
                    "steps": {"type": "array", "items": {"type": "object", "required": ["id", "label"],
                        "properties": {"id": {"type": "string"}, "label": {"type": "string"},
                            "status": {"enum": ["pending", "running", "done", "failed", "skipped"]}}}},
                    "content": {"type": "string"},
                    "size": {"enum": ["small", "medium", "large"]}
                }
            }
        },
        {
            "name": "list_notes",
            "description": "List the owner's notes on evo-pet.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "all": {"type": "boolean", "description": "Include Done and closed notes"},
                    "since": {"type": "integer", "description": "Only notes changed after this seq"}
                }
            }
        }
    ])
}

fn call_tool(client: &Client, name: &str, args: Value) -> anyhow::Result<Value> {
    match name {
        "push_note" => {
            let mut args = args;
            if let Some(map) = args.as_object_mut() {
                map.entry("key").or_insert_with(|| Value::String(new_key()));
            }
            let note: Note = serde_json::from_value(args)?;
            let (created, view) = client.push(&note)?;
            Ok(json!({"created": created, "note": view}))
        }
        "list_notes" => {
            let all = args.get("all").and_then(Value::as_bool).unwrap_or(false);
            let since = args.get("since").and_then(Value::as_u64);
            client.list(all, since)
        }
        other => anyhow::bail!("unknown tool {other}"),
    }
}

pub fn handle(client: &Client, request: &Value) -> Option<Value> {
    let id = request.get("id")?.clone();
    let method = request
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let params = request.get("params").cloned().unwrap_or(Value::Null);
    let result = match method {
        "initialize" => json!({
            "protocolVersion": params.get("protocolVersion").and_then(Value::as_str).unwrap_or(PROTOCOL_VERSION),
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "evo-pet", "version": env!("CARGO_PKG_VERSION")},
        }),
        "ping" => json!({}),
        "tools/list" => json!({"tools": tools()}),
        "tools/call" => {
            let name = params
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            match call_tool(client, name, args) {
                Ok(value) => {
                    json!({"content": [{"type": "text", "text": value.to_string()}], "isError": false})
                }
                Err(err) => {
                    json!({"content": [{"type": "text", "text": format!("{err:#}")}], "isError": true})
                }
            }
        }
        _ => {
            return Some(json!({
                "jsonrpc": "2.0", "id": id,
                "error": {"code": -32601, "message": format!("method not found: {method}")}
            }))
        }
    };
    Some(json!({"jsonrpc": "2.0", "id": id, "result": result}))
}

pub fn serve(client: &Client, input: impl BufRead, mut output: impl Write) -> anyhow::Result<()> {
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<Value>(&line) {
            Ok(request) => handle(client, &request),
            Err(err) => Some(json!({
                "jsonrpc": "2.0", "id": null,
                "error": {"code": -32700, "message": format!("parse error: {err}")}
            })),
        };
        if let Some(response) = response {
            writeln!(output, "{response}")?;
            output.flush()?;
        }
    }
    Ok(())
}
