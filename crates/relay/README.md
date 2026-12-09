# evo-pet-relay

The relay speaks evo-pet/1 (see `protocol/`). Sources post notes and chat messages, devices hold a WebSocket open and
get every change within a second, and the relay sends answers and owner messages back to the sources, signed.

## Run

```sh
cargo run -p evo-pet-relay -- owner add me      # prints the owner's first CLI token
cargo run -p evo-pet-relay                      # serves on 0.0.0.0:8080
```

Docker, from the repository root:

```sh
docker build -f crates/relay/Dockerfile -t evo-pet-relay .
docker run -p 8080:8080 -v evo-pet:/data evo-pet-relay
docker run --rm -v evo-pet:/data evo-pet-relay owner add me
```

| Variable | Default | |
|---|---|---|
| `EVO_PET_BIND` | `0.0.0.0:8080` | listen address |
| `EVO_PET_DATABASE_URL` | `sqlite://evo-pet.db?mode=rwc` | SQLite, or `postgres://...` |
| `EVO_PET_STEP_DONE_DELAY_SECS` | `60` | a note whose steps are all done or skipped moves to Done after this |
| `EVO_PET_DELIVERY_GIVE_UP_AFTER_SECS` | `604800` | retries of an undelivered answer or message stop after this |
| `EVO_PET_PAIRING_CODE_TTL_SECS` | `600` | lifetime of a pairing code |
| `EVO_PET_LIVE_ACTIVITY_INTERVAL_SECS` | `10` | at most one Live Activity update per token per interval |
| `EVO_PET_APNS_KEY_FILE` | | `.p8` key; enables APNs with `EVO_PET_APNS_KEY_ID`, `EVO_PET_APNS_TEAM_ID`, `EVO_PET_APNS_TOPIC` (the app's bundle id) |
| `EVO_PET_APNS_SANDBOX` | | `1` for the development APNs host |
| `EVO_PET_FCM_SERVICE_ACCOUNT_FILE` | | service account JSON; enables FCM HTTP v1 |
| `RUST_LOG` | `info` | log filter |

## Tokens

Every request carries `Authorization: Bearer <token>` (the WebSocket also takes `?token=`).

| Prefix | Who | Made by |
|---|---|---|
| `evp_c_` | the owner's CLI: everything | `owner add`, `token cli`, `POST /v1/cli-tokens` |
| `evp_s_` | one source: its own notes and chats | `POST /v1/sources` (also returns the source's signing secret) |
| `evp_d_` | one device: read, answer, snooze, done, chat | `POST /v1/devices` with a pairing code |

The relay stores only the SHA-256 of a token.

## API

| Route | Who | |
|---|---|---|
| `GET /v1/health` | anyone | `{"status":"ok","protocol":"evo-pet/1"}` |
| `POST /v1/notes` | source, CLI | a `Note`; 201 new, 200 updated in place (same `key`), 422 off-schema, 413 visual over 512 KB |
| `GET /v1/notes`, `GET /v1/notes/{key}` | all | `?all=true` lists Done and closed notes too; `?since=<seq>` only what changed after it |
| `POST /v1/notes/{key}/answer` | device, CLI | an `Answer`; queued for `reply.url` |
| `POST /v1/notes/{key}/snooze` | device, CLI | `{"until": "<RFC 3339>"}` |
| `POST /v1/notes/{key}/done`, `/reopen` | device, CLI | |
| `POST /v1/notes/{key}/close` | source, CLI | `{"reason": "answered_elsewhere" \| "expired" \| "cancelled" \| "closed", "text"?}` |
| `PATCH /v1/notes/{key}/steps/{id}` | source, CLI | a `StepUpdate`; `failed` makes the note urgent |
| `POST /v1/messages` | all | a `ChatMessage`; sources send `from: "source"`, devices `from: "owner"` |
| `GET /v1/chats`, `GET /v1/chats/{chat}/messages` | all | |
| `GET /v1/source`, `PATCH /v1/source` | source | its own record; `inbound_url` |
| `POST /v1/sources`, `GET /v1/sources`, `PATCH /v1/sources/{id}`, `DELETE /v1/sources/{id}` | CLI, device | |
| `POST /v1/sources/{id}/rotate` | CLI, device | a new token and signing secret; the old token stops working |
| `POST /v1/cli-tokens` | CLI, device | `{"name"}` |
| `POST /v1/pairing-codes` | CLI, device | `{"ttl_secs"?}`, 1 to 2592000 (30 days), default `EVO_PET_PAIRING_CODE_TTL_SECS`; one-time 8-character code for the QR on the Devices page |
| `POST /v1/devices` | anyone with a code | `{"code","name","platform"}`; returns the device token |
| `GET /v1/devices`, `DELETE /v1/devices/{id}` | CLI, device | a deleted device's token stops working |
| `PUT /v1/devices/me/push` | device | `{"apns"?, "fcm"?, "live_activity_start"?}`; `null` clears |
| `PUT`, `DELETE /v1/devices/me/live-activities/{key}` | device | the push token of the Live Activity of one note |
| `GET /v1/ws?since=<seq>` | device, CLI | WebSocket |

Errors are `{"error": "<code>", "message": "...", "details"?: [...]}`.

### WebSocket

On connect the relay sends the notes and messages changed after `since` (with `since=0`, the unfinished notes), then
`{"type":"ready","seq":n}`, then each change as it happens: `{"type":"note","seq","note":{...}}` and
`{"type":"message","seq","source_id","message":{...}}`. A client keeps the highest `seq` it saw and reconnects with it.

## Deliveries to sources

An answer goes to the note's `reply.url`; an owner's chat message goes to the source's `inbound_url`. Each is a
`POST` of the `Answer` or `ChatMessage` JSON with:

| Header | |
|---|---|
| `x-evo-pet-event` | `answer` or `message` |
| `x-evo-pet-delivery` | delivery id, the same on every retry |
| `x-evo-pet-timestamp` | Unix seconds |
| `x-evo-pet-signature` | `sha256=` + hex HMAC-SHA256 of `<timestamp>.<body>` keyed by the source's secret |

A source should reject a timestamp more than 5 minutes old. Any 2xx is delivered. A 4xx other than 408, 425 and 429 fails
the delivery for good; anything else is retried with exponential backoff (2 s doubling to 10 min) until the give-up
time, in order per source. Answers made while a source is down wait in the queue. The note's `reply_status` reads
`pending`, `sent` or `failed`.
