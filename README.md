# evo-pet

A desk pet that keeps what your agents and services need from you on screen until it is done.

Pip sits at the edge of your screen. Decisions, tasks, plan steps and small visuals arrive as sticky notes; answer one
with a tap and the answer goes back to whoever asked. The light on Pip's antenna takes the colour of the most urgent
note, so a glance tells you whether anything is waiting.

Status: design done, first code under way. Nothing to install yet.

## Notes

| Kind | For | Actions |
|---|---|---|
| Decide | a choice someone needs from you | the options, the recommended one marked; reply in words |
| Do | a task only you can do | Done |
| Step | the steps of a plan or pipeline, moved by webhook | Open run |
| Visual | an SVG, an HTML page or an HTML canvas | Expand, Open in browser |
| FYI | news | stays in the tray |

Any note can be urgent. Every note has Snooze, Open link and Mute source.

## Pieces

- **relay**: a small server you host yourself (Rust). It takes notes over HTTP, keeps their state and pushes them to
  your devices.
- **desktop**: macOS, Windows and Linux (Tauri).
- **mobile**: iOS and Android (Expo), with Live Activities, widgets and an Android bubble.
- **`evo-pet push`** and an MCP server, so an agent on any machine can leave you a note.
- A plugin for the [evo-agents](https://github.com/maycuatroi1/evo-agents) hub that sends its decisions and notices to
  evo-pet and bridges its group chats.

## Sending a note

```sh
curl -X POST https://pet.example.com/v1/notes \
  -H "Authorization: Bearer $EVO_PET_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"kind": "decide", "key": "deploy/42", "title": "Deploy now or after the backup?",
       "options": [{"id": "now", "label": "Deploy now"}, {"id": "wait", "label": "Wait"}],
       "recommended": "now", "reply": {"url": "https://ci.example.com/hooks/answer"}}'
```

Sending the same `key` again updates the note in place on every device.

## License

MIT
