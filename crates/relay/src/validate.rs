use evo_pet_protocol::SCHEMA;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};

use crate::error::{ApiError, ApiResult};

pub const MAX_BODY_BYTES: usize = 512 * 1024;

pub struct Validators {
    pub note: jsonschema::Validator,
    pub step_update: jsonschema::Validator,
    pub answer: jsonschema::Validator,
    pub chat_message: jsonschema::Validator,
}

fn build(schema: &Value, def: &str) -> jsonschema::Validator {
    let wrapper = json!({
        "$schema": schema["$schema"],
        "$defs": schema["$defs"],
        "$ref": format!("#/$defs/{def}"),
    });
    jsonschema::options()
        .should_validate_formats(true)
        .build(&wrapper)
        .unwrap_or_else(|e| panic!("protocol schema {def} does not compile: {e}"))
}

impl Validators {
    pub fn new() -> Self {
        let schema: Value = serde_json::from_str(SCHEMA).expect("protocol schema is JSON");
        Self {
            note: build(&schema, "Note"),
            step_update: build(&schema, "StepUpdate"),
            answer: build(&schema, "Answer"),
            chat_message: build(&schema, "ChatMessage"),
        }
    }
}

impl Default for Validators {
    fn default() -> Self {
        Self::new()
    }
}

pub fn parse_json(body: &[u8]) -> ApiResult<Value> {
    serde_json::from_slice(body).map_err(|e| ApiError::BadRequest(format!("body is not JSON: {e}")))
}

pub fn typed<T: DeserializeOwned>(validator: &jsonschema::Validator, value: Value) -> ApiResult<T> {
    let details: Vec<String> = validator
        .iter_errors(&value)
        .map(|e| {
            let path = e.instance_path.to_string();
            if path.is_empty() {
                e.to_string()
            } else {
                format!("{path}: {e}")
            }
        })
        .collect();
    if !details.is_empty() {
        return Err(ApiError::Invalid(details));
    }
    serde_json::from_value(value).map_err(|e| ApiError::invalid(e.to_string()))
}

pub fn check_visual_size(value: &Value) -> ApiResult<()> {
    for field in ["body", "content"] {
        if let Some(text) = value.get(field).and_then(Value::as_str) {
            if text.len() > MAX_BODY_BYTES {
                return Err(ApiError::TooLarge(format!(
                    "{field} is {} bytes; the limit is {MAX_BODY_BYTES}",
                    text.len()
                )));
            }
        }
    }
    Ok(())
}
