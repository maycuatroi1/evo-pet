# evo-pet/1

`evo-pet-1.schema.json` is the only definition of the protocol (JSON Schema 2020-12). It covers four bodies:

| Definition | Used by |
|---|---|
| `Note` | `POST /v1/notes`; the same `key` again updates the note in place |
| `StepUpdate` | `PATCH /v1/notes/{key}/steps/{id}` |
| `Answer` | the reply to a note, sent to `reply.url` and synced across devices |
| `ChatMessage` | chat between the owner and a source |

`@evo-pet/protocol` (zod, `packages/protocol`) and the `evo-pet-protocol` crate (serde, `crates/protocol`) are written by
hand and checked against the schema: each runs every file of `fixtures/<Definition>/` (`valid-*` must be accepted,
`invalid-*` rejected) through the schema and through its own types. Add a fixture with every change to the schema.
