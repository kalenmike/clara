---
title: Terminal app
description: A full-screen Clara client for a terminal, with Spaces, threads, commands, and mentions.
sidebar_position: 3
---

# Terminal app

## Summary

`apps/tui` is a full-screen Clara client that runs in a terminal on Node 22. It
pairs a device through the same client SDK as the web app, keeps five Spaces
close, lists threads by mailbox, streams a transcript, and sends prompts,
harness commands, and mentions. It is a client surface: Clara still reaches
every harness through the hub and a paired adapter.

## User flow

1. Run `pnpm tui`, or pass `--pair` with a code from `clara pair hub`. A device
   is stored in the SDK state directory and reused on later runs.
2. The header shows the pixel aperture mark, the Clara version, the connection
   state, and five numbered Space slots. The active slot is inverse.
3. Press `Alt+1` through `Alt+5` to switch Spaces, or use `Ctrl+Left` and
   `Ctrl+Right` to cycle the filled slots. `Ctrl+1` through `Ctrl+5` also work
   on terminals that report those combinations. Slot colors follow the same
   attention states as the web sidebar.
4. Type a message and press Enter. User messages paint a full-width background;
   assistant text stays plain and reasoning or tool rows stay dim.
5. Open `/threads` to choose Inbox, Drafts, Outbox, or Snoozed work, or a new
   thread. `/projects` and `/harness` choose where new work starts.
6. `/models` and `/agents` choose the catalog for the active thread or the next
   one. `/spaces` manages which five Spaces occupy the header slots.
7. When the agent asks a question, the transcript keeps its text and options and
   a focused panel above the composer shows one question at a time. `↑/↓`
   chooses, `Enter` records and moves on, `Space` toggles multi-select and
   boolean answers, `←/→` move between questions, and `Esc` skips the form.
8. Type `/` for commands and `@` for files, agents, skills, and references. Use
   `Ctrl+O` to change how much reasoning and activity the transcript shows, and
   `Alt+H` for the shortcut and command overlay. `/spaces` remains the fallback
   when a terminal does not send Alt combinations.

## Core business rules

1. **Clara commands are local.** `/spaces`, `/projects`, `/harness`, `/models`,
   `/agents`, `/threads`, `/new`, `/interrupt`, `/permissions`, `/help`, and
   `/quit` never reach the harness. A reserved name always wins over a harness
   command. Every harness command is addressable as `/<harness-kind>:<name>`
   even when its plain name is reserved.
2. **Space slots mirror attention.** A filled slot shows violet for a pending
   question, red for an error, blue for a finished Plan, amber for an unread
   reply, green while work runs, and grey when quiet. The active slot keeps its
   action color and uses inverse text. Attention uses the same priority as the
   web client: question, error, plan, review.
3. **Threads use the web mailbox.** Inbox means the person is needed, Drafts
   means no conversation has started, Outbox means the agent owes the next turn,
   and Snoozed reads `metadata.snoozed`. Delegated sub-agent runs never appear as
   rows. Opening an unread thread reports the newest idle transition through the
   view API so its indicator clears.
4. **One event stream per online harness.** Every event feeds the shared chat
   store, so background threads keep their state. Derived badges and thread
   lists refresh after durable events and at a bounded stale interval; text
   deltas only update the open transcript.
5. **The transcript is client-rendered.** User blocks use an explicit background
   and text color. Assistant messages use the terminal foreground. Reasoning,
   tools, shell rows, and system plumbing are dim; errors are red. A question
   tool keeps its text and options visible at Focus and shows the recorded
   answers after it settles. Long content is wrapped by display width, including
   wide characters, and scrolled inside a fixed viewport.
6. **The composer is one focus owner.** While a picker, approval, or question is
   open it owns the keyboard. Otherwise Enter sends, `Ctrl+J` inserts a newline,
   and `Ctrl+C` interrupts a run, clears input, or quits on a second press.
   Palette selection replaces the active `/` or `@` token. The transcript scrolls
   with `PgUp`/`PgDn` (page), `Shift+Up`/`Shift+Down` (one line),
   `Ctrl+U`/`Ctrl+D` (half page), `Ctrl+Home`/`Ctrl+End` (oldest/newest), and the
   mouse wheel (three lines). `Esc` returns to the newest tail when no palette,
   picker, or question is open. A scrolled viewport keeps its place while new
   replies arrive; sending, switching threads, or starting a new thread returns
   to the tail.
7. **Questions are answered one field at a time.** Pending forms load for the
   open thread and the first one takes focus. The panel steps through visible
   fields, keeps defaults and earlier answers, and windows long option lists.
   `Enter` submits the last field through the forms API; `Esc` cancels it.
   Approvals win, and a thread switch discards the open prompt.
8. **New threads are created on first send.** The current Project and harness
   location, plus the last model and agent chosen for that harness, seed the
   session. Choosing a different Project or harness clears the selected thread
   and returns the composer to new-thread mode.
9. **Preferences are device-local.** Five Space IDs, active Space, last Project,
   location, thread, agent, and model per harness, and prompt history live in the
   TUI state file. No credential, pairing code, or device key is written there.

## Edge cases

- **No paired device** — the app shows the pairing screen instead of failing.
  A bad or expired code stays on that screen with the error.
- **No Spaces or no project locations** — the header still renders and the
  notice says what to create. A Space with no linked location has no sessions
  and is not an error.
- **Offline harness** — its stream is not opened; catalog and location rows show
  it as offline and cannot be selected for a new thread.
- **Permission pending** — the approval request takes focus; `1` allows once,
  `2` always allows, and `3` rejects. The request remains queued until answered.
- **Question pending** — the form takes focus after any approval. Empty optional
  fields are omitted, and a failed reply or skip restores the form and answers.
- **Stream drop** — the status line shows reconnecting; a recovered stream
  rehydrates the open transcript and refreshes badges because no event replay is
  guaranteed.
- **Terminal resize** — wrapped lines and the transcript viewport are recomputed
  from the current width and height, and a scrolled offset is clamped back into
  range.
- **Mouse capture** — wheel reporting uses SGR mode. Hold Shift while dragging to
  select text, or set `CLARA_TUI_MOUSE=0` to leave the mouse to the terminal.
- **`NO_COLOR` or a dumb terminal** — colors degrade; the app refuses to start
  without an interactive TTY. `--self-check` verifies the offline surface.

## Out of scope

- Message editing, retract, fork, forward, undo, attachments, and image uploads
- Conditional form `when` rules and custom answers for option fields
- Archived threads, search, diff, Git, terminal side panels, and custom themes
- Packaging the TUI inside the `clara` Bun binary

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Entry: `pnpm tui` (`tsx`), `pnpm tui:build` (`tsup`), and `pnpm tui:test`.
- Connection: `connectClara` and `createFileDeviceStore` from `@clara/sdk/node`.
- Streams: one `superviseHarnessStream` per `onlineHarnessIDs`; all events go to
  `chatStore`.
- Reads: `space.list`, `harness.list`, `session.list`, `session.signals`,
  `session.active`, `permission.request.list`, `message.list`, and
  `session.form.list`.
- Writes: `session.create`, `session.prompt`, `session.command`,
  `session.switchAgent`, `session.switchModel`, `session.interrupt`,
  `session.view`, `permission.reply`, `session.form.reply`, and
  `session.form.cancel`.
- Questions: `src/state/questions.ts`, `src/components/QuestionPrompt.tsx`, and
  `src/transcript/questions.ts`.
- Catalogs: `model.list`, `provider.list`, `agent.list`, `command.list`,
  `skill.list`, `reference.list`, and `file.find`.
- Config: `CLARA_TUI_CONFIG`, else `$XDG_STATE_HOME/clara/tui.json`, else
  `~/.local/state/clara/tui.json`; Windows uses `%LOCALAPPDATA%`.
- Terminal input: Ink's Kitty keyboard protocol runs in auto mode; SGR mouse
  reporting is enabled by default and `CLARA_TUI_MOUSE=0` disables it.
- Offline: `pnpm tui -- --self-check`. Boundaries: the app imports only the SDK,
  Ink, React, string-width, and Node built-ins; `pnpm check:boundaries` enforces it.

</details>
