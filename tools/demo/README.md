# README demo

`record-cli-demo.sh` records the CLI tour at the top of the repository README
and renders it to `assets/clara-cli.gif`.

Requirements: the installed `clara` command, `asciinema` 2.4+, and `agg` 1.7+.

```bash
tools/demo/record-cli-demo.sh
```

The script records the installed `clara` (override with `CLARA_BIN=...`), writes
the intermediate cast to `dist/demo/clara-cli.cast`, and renders the gif at
`assets/clara-cli.gif`. The session is scripted, so no typing is needed.
It runs from the checkout root; set `DEMO_CWD` to name a different project in
the adapter check. The render prefers JetBrains Mono Nerd Font when fontconfig
finds it and otherwise uses agg's built-in font list; set `DEMO_FONT` to pick a
different family.

The demo uses the live hub: `clara status` shows the paired devices and adapters,
and `clara adapters verify opencode` probes the running OpenCode adapter. Run it
on a machine where the stack is up.
