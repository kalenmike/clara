---
title: Terminal app
description: A full-screen Clara client for a terminal, with Spaces, threads, commands, and mentions.
sidebar_position: 3
---

# Terminal app

## Summary

`apps/tui` is a full-screen Clara client, shipped as a standalone Bun `clara-tui`
binary or run from a Node 22 checkout. It pairs a device through the same client
SDK as the web app, keeps five Spaces close, lists threads by mailbox, streams a
transcript, and sends prompts, harness commands, and mentions. Clara still
reaches every harness through the hub and a paired adapter.

## User flow

1. Install with `clara interfaces tui install` or upgrade an existing install with
   `clara interfaces tui upgrade` only when a newer release exists; or run `pnpm tui` from a checkout.
   `clara interfaces tui` launches it and `--pair` accepts a `clara clients pair` code.
2. The header shows the name and transport (`Clara · local` or `Clara · relay`)
   with the version below, the notice top right, and the scroll hint on the
   second row. A live stream has no indicator; other states follow the transport.
3. Press `Alt+1` through `Alt+5` to switch Spaces, or use `Ctrl+Left` and
   `Ctrl+Right` to cycle the filled slots. `Ctrl+1` through `Ctrl+5` also work
   on terminals that report those combinations. Slot colors follow the web
   attention states.
4. Type a message and press Enter. User messages paint a full-width background;
   assistant text stays plain and activity stays dim. The breadcrumb names Space,
   Project, and thread; the details line names harness, model, agent, provider.
5. Open `/threads` to choose Inbox, Drafts, Outbox, or Snoozed work, or a new
   thread. `/projects` and `/harness` choose where new work starts.
6. `/models` and `/agents` choose the catalog for the active thread or the next
   one. `/spaces` manages which five Spaces occupy the header slots.
7. When the agent asks a question, a focused panel shows one field at a time.
   `↑/↓` chooses, `Enter` advances, `Space` toggles multi-select, `←/→` moves
   between fields, and `Esc` skips the form.
8. Type `/` for commands and `@` for files, agents, skills, and references; the
   composer placeholder names both. `Ctrl+O` changes transcript detail, and
   `Alt+H` opens the shortcut and command overlay.

## Core business rules

1. **Clara commands are local.** `/spaces`, `/projects`, `/harness`, `/models`,
   `/agents`, `/threads`, `/new`, `/archive`, `/snooze`, `/interrupt`,
   `/permissions`, `/help`, and `/quit` never reach the harness. Reserved names
   win over harness commands; a harness command stays reachable as `/<kind>:<name>`.
2. **Space slots mirror attention.** A filled slot shows violet for a pending
   question, red for an error, blue for a finished Plan, amber for an unread
   reply, green while work runs, and grey when quiet. The active slot keeps its
   action color and uses inverse text. Attention follows question, error, plan,
   review.
3. **Threads use the web mailbox.** Inbox means the person is needed, Drafts
   means no conversation has started, Outbox means the agent owes the next turn,
   and Snoozed reads `metadata.snoozed`. Delegated sub-agent runs never appear as
   rows. Opening an unread thread reports its newest idle view; `/snooze` toggles
   that marker in place and `/archive` clears the transcript for a new thread.
4. **One event stream per online harness.** Every event feeds the shared chat
   store, so background threads keep their state. Derived badges and thread
   lists refresh after durable events and at a bounded stale interval; text
   deltas only update the open transcript.
5. **The transcript is client-rendered.** User blocks, including answers, use a
   filled background and text color with padding on all sides; assistant text
   uses the terminal foreground. Reasoning, tools, shell rows, and plumbing are
   dim, errors are red, and a question tool keeps its options and answers
   visible. One blank row separates messages; long content wraps by display width.
6. **The composer is one focus owner.** While a picker, approval, or question is
   open it owns the keyboard. Otherwise Enter sends, `Ctrl+J` inserts a newline,
   and `Ctrl+C` interrupts a run, clears input, or quits on a second press.
   Palette selection replaces the active `/` or `@` token. Command names match
   exact, prefix, then substring before descriptions. The transcript scrolls by
   page, line, half-page, oldest/newest, and wheel; `Esc` returns to the newest
   tail. New replies keep a scrolled view's place; send or switch returns there.
7. **Questions are answered one field at a time.** Pending forms load for the
   open thread and the first takes focus. The panel keeps defaults and earlier
   answers, and `Enter` submits the last field; answers appear in the thread
   immediately, and `Esc` or a thread switch discards the open prompt.
8. **New threads are created on first send.** The current Project and harness,
   plus the last model and agent for that harness, seed the thread. Choosing a
   different Project or harness clears the selected thread.
9. **Preferences are device-local.** Five Space IDs, active Space, last Project,
   location, thread, agent, and model per harness, and prompt history live in the
   TUI state file. No credential, pairing code, or device key is written there.
10. **Thread state matches the web client.** The breadcrumb appends
    `Needs Input`, `Error`, `Ready for Review`, `Thread Complete`, `Running`, or
    `Idle` after the thread name with the shared attention labels and web
    priority. The bottom hint is only `Alt+H help`.

## Edge cases

- **No paired device** — the app shows the pairing screen instead of failing.
  A bad or expired code stays on that screen with the error.
- **No Spaces or no project locations** — the header still renders and the
  notice says what to create. A Space with no linked location has no threads
  and is not an error.
- **Offline harness** — its stream is not opened; catalog and location rows show
  it as offline and cannot be selected for a new thread.
- **Permission pending** — the approval request takes focus; `1` allows once,
  `2` always allows, and `3` rejects. `2` is hidden and ignored when the harness
  cannot remember the answer. The request remains queued until answered.
- **Question pending** — the form takes focus after any approval. Empty optional
  fields are omitted, and a failed reply or skip restores the form and answers.
- **Stream drop** — the header shows reconnecting; a recovered stream clears the
  latest notice, rehydrates the open transcript, and refreshes badges because no
  event replay is guaranteed.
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
- Browsing archived threads, search, diff, Git and Tool Calls side-panel views, and custom themes
- Packaging the terminal inside the `clara` Bun binary instead of the separate `clara-tui`

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Entry: `pnpm tui` (`tsx`), `pnpm tui:build` (`tsup`), `pnpm tui:binary` (`bun build --compile`), and `pnpm tui:test`; `pnpm task tui` manages the checkout binary; `clara interfaces tui install` pulls the registry release and `clara interfaces tui upgrade` updates an existing install when a newer build exists, recording registry provenance; the CLI uses hub `/v1/interfaces` while a local hub runs and falls back to the local installer when it is down.
- Connection: `connectClara` and `createFileDeviceStore` from `@clara/sdk/node`; transport comes from the paired room, not `relayStatus`.
- Streams: one `superviseHarnessStream` per `onlineHarnessIDs`; all events go to
  `chatStore`.
- Reads: `space.list`, `harness.list`, `thread.list`, `thread.signals`,
  `thread.active`, `permission.request.list`, `message.list`, and
  `thread.form.list`.
- Writes: `thread.create`, `thread.prompt`, `thread.command`,
  `thread.switchAgent`, `thread.switchModel`, `thread.interrupt`, `thread.update`,
  `thread.view`, `permission.reply`, `thread.form.reply`, and
  `thread.form.cancel`.
- Questions: `src/state/questions.ts`, `src/components/QuestionPrompt.tsx`, and
  `src/transcript/questions.ts`.
- Catalogs: `model.list`, `provider.list`, `agent.list`, `command.list`,
  `skill.list`, `reference.list`, and `file.find`.
- Status: `resolveThreadStatus` mirrors the web priority and reuses
  `ATTENTION_LABELS` from the client SDK for `Needs Input`, `Error`,
  `Ready for Review`, and `Thread Complete`.
- Config: `CLARA_TUI_CONFIG`, else `$XDG_STATE_HOME/clara/tui.json`, else
  `~/.local/state/clara/tui.json`; Windows uses `%LOCALAPPDATA%`.
- Terminal input: Ink's Kitty keyboard protocol runs in auto mode; SGR mouse
  reporting is enabled by default and `CLARA_TUI_MOUSE=0` disables it.
- Offline: `pnpm tui -- --self-check`, or `clara-tui --self-check` for the standalone binary. Boundaries: the app imports only the SDK, Ink, React, string-width, and Node built-ins; `pnpm check:boundaries` enforces it.

</details>
