use std::fs;
use std::path::PathBuf;

use evo_pet_protocol::{Answer, ChatMessage, Note, StepUpdate, SCHEMA};
use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Value};

fn fixtures(def: &str) -> Vec<(String, Value)> {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../protocol/fixtures")
        .join(def);
    let mut out: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .map(|p| {
            let name = p.file_name().unwrap().to_string_lossy().into_owned();
            (
                name,
                serde_json::from_str(&fs::read_to_string(&p).unwrap()).unwrap(),
            )
        })
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

fn validator(def: &str) -> jsonschema::Validator {
    let schema: Value = serde_json::from_str(SCHEMA).unwrap();
    let wrapper = json!({
        "$schema": schema["$schema"],
        "$defs": schema["$defs"],
        "$ref": format!("#/$defs/{def}"),
    });
    jsonschema::validator_for(&wrapper).unwrap()
}

fn check<T: DeserializeOwned + Serialize>(def: &str) {
    let validator = validator(def);
    let all = fixtures(def);
    assert!(!all.is_empty());
    for (name, value) in all {
        let schema_ok = validator.is_valid(&value);
        if name.starts_with("valid-") {
            assert!(schema_ok, "{def}/{name}: schema must accept");
            let typed: T = serde_json::from_value(value.clone())
                .unwrap_or_else(|e| panic!("{def}/{name}: serde must accept: {e}"));
            let back = serde_json::to_value(&typed).unwrap();
            assert!(
                validator.is_valid(&back),
                "{def}/{name}: serialized value must match the schema"
            );
        } else {
            assert!(!schema_ok, "{def}/{name}: schema must reject");
        }
    }
}

#[test]
fn note_matches_schema() {
    check::<Note>("Note");
}

#[test]
fn step_update_matches_schema() {
    check::<StepUpdate>("StepUpdate");
}

#[test]
fn answer_matches_schema() {
    check::<Answer>("Answer");
}

#[test]
fn chat_message_matches_schema() {
    check::<ChatMessage>("ChatMessage");
}
