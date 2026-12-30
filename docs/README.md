---
title: Internal documentation
slug: /
sidebar_position: 0
---

# Internal documentation

This is the canonical index for developer and agent documentation. If a document
is not listed here, it is not part of the internal set.

End-user documentation lives separately in `tools/docs/guide/`, is indexed at
`tools/docs/guide/index.md`, and is published at `/guide/`. Internal docs are
published at `/internals/` behind a visible "Internal" banner. They describe how
Clara works; the guide describes how to use it.

## Rules

1. **One canonical doc per topic.** Extend the existing document; never fork a
   second version of the same subject. A topic that outgrows one page becomes a
   folder with an `index.md`, and that index is the canonical entry for the
   topic.
2. **Every document is listed in an index.** This root index lists every flat
   page and every topic folder's `index.md`. A folder index lists its own
   children; do not repeat those children here. A new document is not merged
   until it has a row in the right index.
3. **Write docs only for what code cannot answer.** No meeting notes, no per-task
   plans, no research dumps.
4. **Delete superseded content.** Git history is the record.
5. **Relative links only, and every link must resolve.**
6. **Filenames are lowercase-with-dashes, in English.**
7. **Feature specs follow one shape.** Write and update them with
   [features/GUIDE.md](features/GUIDE.md).
8. **Feature records are not canonical docs.** `docs/records/NNN-slug.md` is
   append-only and intentionally unindexed. Historical records stay in Git
   history; the canonical docs describe current behaviour.
9. **Keep the two sets separate.** Developer and agent documentation stays here.
   End-user pages live in `tools/docs/guide/` and are listed in its own index.
   Do not publish internal implementation detail in the guide.
10. **User-visible behavior changes update the guide.** If people can see the
    change, edit the matching page under `tools/docs/guide/` in the same change.
11. **Guide pages never link into internal docs.** The guide may link to the
    developer documentation landing page, not to individual specs.
12. **Write platform behavior as harness and adapter.** The hub and web client
    are harness-neutral. Name a harness, such as OpenCode, only for its included
    adapter, its install commands, or a fact specific to that harness.

## Index

### Architecture

| Document                                                | Read when…                                                       |
| ------------------------------------------------------- | ---------------------------------------------------------------- |
| [overview.md](architecture/overview.md)                 | You need the repository layout, modes, auth model, or event flow |
| [api.md](architecture/api.md)                           | You are working on the hub API, OpenAPI, or read-only MCP        |
| [relay.md](architecture/relay.md)                       | You are working on the Worker, Durable Object, or remote access  |
| [e2ee.md](architecture/e2ee.md)                         | You are working on pairing, key derivation, or encrypted frames  |
| [client-protocol.md](architecture/client-protocol.md)   | You are implementing or debugging a portable Clara client        |
| [harness-protocol.md](architecture/harness-protocol.md) | You are working on the harness protocol frames or transport      |
| [registry.md](architecture/registry.md)                 | You are working on registry sources, packages, or signatures     |
| [sdk.md](architecture/sdk.md)                           | You are working on the client SDK, its exports, or its consumers |

### Standards

| Document                               | Read when…                                        |
| -------------------------------------- | ------------------------------------------------- |
| [glossary.md](glossary.md)             | You need the canonical meaning of a Clara term    |
| [development.md](development.md)       | You are developing Clara or running its dev tools |
| [ui.md](ui.md)                         | You are adding or changing a shared component     |
| [features/GUIDE.md](features/GUIDE.md) | You are writing or updating a feature spec        |

### Features

| Document                                                  | Read when…                                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------------------- |
| [capabilities.md](features/capabilities.md)               | You need to know what ships, what is partial, or what is missing            |
| [connection.md](features/connection.md)                   | You are working on pairing a client or the encrypted connection             |
| [hub-service.md](features/hub-service.md)                 | You are working on the hub executable, ports, or service lifecycle          |
| [harness-adapters.md](features/harness-adapters.md)       | You are working on harness adapters, install, or adapter transport          |
| [ssh-host-links.md](features/ssh-host-links.md)           | You are working on hub-owned SSH forwards, remote adapter control, logs     |
| [registry.md](features/registry.md)                       | You are working on registry sources, installs, or the theme gallery         |
| [thread-panel.md](features/thread-panel.md)               | You are working on the Thread info, Git, Terminal, or Plan side panel       |
| [cases.md](features/cases.md)                             | You are working on Case tracking, summaries, or the Cases view              |
| [running.md](features/running.md)                         | You are working on the Running view or live in-flight tool tracking         |
| [chat/index.md](features/chat/index.md)                   | You are working on chat, approvals, the composer, or fork/forward           |
| [threads/index.md](features/threads/index.md)             | You are working on the Space browser or thread lifecycle                    |
| [panel/index.md](features/panel/index.md)                 | You are working on the hub panel, its controls, or its network view         |
| [orchestration/index.md](features/orchestration/index.md) | You are working on the engine, packages, runs, or Clara Lab                 |
| [install.md](features/install.md)                         | You are working on install, updates, caching, or offline behavior           |
| [desktop.md](features/desktop.md)                         | You are working on the native desktop shell or its build                    |
| [desktop-setup.md](features/desktop-setup.md)             | You are working on first-run hub setup from the desktop app                 |
| [tui.md](features/tui.md)                                 | You are working on the terminal client                                      |
| [settings.md](features/settings.md)                       | You are working on the Settings page, tabs, or simplified view              |
| [sync.md](features/sync.md)                               | You are working on client settings sync, its protocol, or the Sync tab      |
| [theme.md](features/theme.md)                             | You are working on appearance, color themes, or light/dark mode             |
| [models.md](features/models.md)                           | You are working on model visibility, the Models tab, or model details       |
| [model-picker.md](features/model-picker.md)               | You are working on model picker search or favorite models                   |
| [notifications.md](features/notifications.md)             | You are working on Attention alerts, desktop notifications, or alert sounds |
| [scheduled-jobs.md](features/scheduled-jobs.md)           | You are working on durable scheduled jobs or limit reminders                |
| [master-control.md](features/master-control.md)           | You are working on the Ctrl+P command panel or opening a thread by ID       |
| [shortcuts.md](features/shortcuts.md)                     | You are working on keyboard behavior                                        |
| [voice-input.md](features/voice-input.md)                 | You are working on dictation in the composer or its setting                 |
| [voice-output.md](features/voice-output.md)               | You are working on reading replies aloud or the voice output setting        |
| [wake-word.md](features/wake-word.md)                     | You are working on wake word detection, its setting, or dictation start     |
