---
title: Terminal app
description: Use Clara in a full-screen terminal with Spaces, threads, commands, and mentions.
sidebar_position: 12
---

# Terminal app

The Clara terminal app is a full-screen client for the machine where you run
your harness. It keeps five Spaces close, shows the same Attention states as the web
app, and streams replies without opening a browser.

## Install and start

Install the terminal client from the signed registry:

```bash
clara interfaces tui install
clara interfaces tui upgrade   # install a newer release when one exists
clara interfaces tui
```

`clara registry install clara/interfaces/tui` resolves the same package across
your registry sources. `clara interfaces tui upgrade` requires an existing
install, resolves the newest build for this platform, and only installs when it
is newer; it accepts `--registry <id>`, `--base-url <url>`, and `--json`.
`clara interfaces tui status` shows the installed version, and
`clara interfaces tui uninstall` removes it. Pass `--version <v>` to pin a
release. In the hub panel, the **Interfaces** view on the hub host shows the
terminal's installed version and provenance and offers Install, Upgrade, and
Uninstall with exact CLI hints when a host command is unavailable.

From a Clara checkout, run the source client directly:

```bash
pnpm tui
```

To build and install a standalone binary from that checkout:

```bash
pnpm tui:binary
pnpm task tui install
clara-tui
```

`pnpm task tui build`, `reinstall`, `smoke`, and `uninstall` manage the checkout
build.

If this is the first run, the app asks for a pairing code. In another terminal:

```bash
clara clients pair
```

Paste the code and press Enter. The device is saved, so later runs start
directly. Use `--store <path>` to keep the device file somewhere else.

## The screen

- **Header** — the Clara mark, the name and transport (`Clara · local` or
  `Clara · relay`), the version below the name, and five Space slots. A live
  stream shows no status indicator; `● connecting`, `● reconnecting`, and
  `● offline` appear after the transport only when the stream is not live. The
  latest notice sits at the top right, the scroll hint stays on the second row,
  `Alt+1` through `Alt+5` switch slots, and `Ctrl+Left` / `Ctrl+Right` cycle the
  filled ones.
- **Breadcrumb** — the line under the Space slots names the Space, the Project,
  and the open thread. The open thread's state (`Needs Input`, `Error`,
  `Ready for Review`, `Thread Complete`, `Running`, or `Idle`) follows the
  thread name.
- **Space slots** — violet means a question is waiting, red means a failed run,
  blue means a finished Plan, amber means an unread reply, green means work is
  running, and grey means quiet. The active slot is highlighted.
- **Transcript** — your messages and submitted question answers have a filled
  background, and one blank row separates messages. Agent replies use the
  terminal foreground. Thinking, tool calls, and system rows are dim. `Ctrl+O`
  shows more or less of that activity. Scroll with `PgUp`/`PgDn`, `Shift+Up`/
  `Shift+Down`, `Ctrl+U`/`Ctrl+D`, `Ctrl+Home`/`Ctrl+End`, or the mouse wheel.
  The header shows how far you are scrolled up; `Esc` returns to newest.
- **Composer** — the input at the bottom. Enter sends, and `Ctrl+J` adds a
  newline. The placeholder names `/` commands and `@` mentions. The line under
  the composer shows the harness, model, agent, and provider the next prompt
  will use. `Alt+H` opens the shortcut and command reference.

## Commands

Type `/` to see commands. Keep typing to narrow the list; Clara matches command
names first and searches descriptions only when no name matches. Clara commands
stay in the terminal and are never sent to the harness:

| Command        | What it does                                     |
| -------------- | ------------------------------------------------ |
| `/spaces`      | Pick the Spaces kept in the five header slots    |
| `/projects`    | Choose a Project in the active Space             |
| `/harness`     | Choose which harness and folder starts new work  |
| `/models`      | Choose a provider and model                      |
| `/agents`      | Choose an agent                                  |
| `/threads`     | Open Attention, Drafts, Working, or Snoozed work |
| `/new`         | Start a new thread on the selected Project       |
| `/archive`     | Archive the open thread and start fresh          |
| `/snooze`      | Snooze the open thread, or bring it back         |
| `/interrupt`   | Stop the current run                             |
| `/permissions` | Review pending approvals                         |
| `/yolo`        | Turn automatic approval on or off                |
| `/help`        | Show the command and key reference               |
| `/quit`        | Disconnect and exit                              |

Harness commands appear after Clara commands. If a harness command has the same
name as a Clara command, run it as `/<harness-kind>:<name>`, for example
`/opencode:review`.

## Mentions

Type `@` to insert a file, agent, skill, or reference into your message. Keep
typing to narrow the list, then press Enter. Mentions are ordinary prompt text;
`@` in the middle of a word is left alone.

## Answer a question

When an agent asks a question, the question and its options stay in the
transcript and a question panel appears above the composer. The panel shows one
question at a time. Use `Up`/`Down` to choose an option, `Enter` to record it and
move on, and `Space` to toggle multi-select or a yes/no answer. `Left`/`Right`
move between questions, and `Esc` skips the form. The last `Enter` sends the
answers back to the agent. The submitted question and answer appear in the
message history immediately.

## Threads and Spaces

`/threads` groups work the same way as the web app:

- **Attention** needs you: a question, approval, failed run, finished Plan, or unread
  reply.
- **Drafts** have no conversation yet.
- **Working** are waiting on the agent, including runs that are still working.
- **Snoozed** were put aside and return when the snooze time ends.

Each row has a colored marker for its state. A new thread is created when you
send its first message, so choosing `/new` and then changing your mind does not
leave empty threads behind.

`/snooze` puts the open thread under Snoozed and keeps it on screen; run it again
to bring the thread back. `/archive` files the open thread and its sub-agent
runs away and clears the screen for a new one. Archived threads no longer appear
in `/threads`.

`/spaces` sets which Spaces fill the five slots. At five, adding another removes
the oldest slot that is not active. The active Space cannot be removed.

## Troubleshooting

- **The app says it needs an interactive terminal** — run it directly in a
  terminal, not through a pipe or CI.
- **Pairing fails** — pairing codes expire and work once. Print a new one with
  `clara clients pair`.
- **A harness is offline** — its rows are disabled until its adapter connects.
  Check the hub panel or `clara adapters status`.
- **Alt shortcuts do nothing** — some terminals send plain digits for Alt
  combinations. Use `Ctrl+Left` / `Ctrl+Right` or `/spaces` instead.
- **The mouse wheel does not scroll** — the terminal may not report SGR mouse
  events. Use `PgUp`/`PgDn`. Set `CLARA_TUI_MOUSE=0` to give the mouse back to
  the terminal for selection.
- **No colors** — the terminal app respects `NO_COLOR` and still works without
  color.

Message editing, forks, attachments, and the Git and Tool Calls side-panel views
are available in the web client but not in the terminal app.
