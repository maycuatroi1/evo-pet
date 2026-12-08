# evo-pet CLI

```sh
export EVO_PET_URL=https://relay.example.com
export EVO_PET_TOKEN=evp_c_...        # or {"url": "...", "token": "..."} in ~/.config/evo-pet/config.json
evo-pet push --kind decide --title "Ship it?" --option yes=Yes --option no=No --recommended yes
evo-pet push --key build-42 --kind step --title "Build" --step compile=Compile=running --step test=Test
evo-pet push --kind visual --title "Chart" --content-file chart.html
evo-pet push --title "Notes" --body-file -   # body from stdin
evo-pet list --all
```

The same key updates a note in place. `evo-pet mcp` serves MCP over stdio with the tools `push_note` and `list_notes`:

```json
{"mcpServers": {"evo-pet": {"command": "evo-pet", "args": ["mcp"], "env": {"EVO_PET_URL": "...", "EVO_PET_TOKEN": "..."}}}}
```
