---
title: Retained history
description: Keep thread transcripts on the hub for offline review and export.
sidebar_position: 4
---

# Retained history

## Summary

Retained history is an optional hub feature that stores full thread transcripts
locally, including sub-agent threads, so a conversation can still be reviewed
after its adapter is gone. Export writes compressed NDJSON files and keeps a
small tombstone for later reads.

## User flow

1. Open the hub panel's **Network** view and turn on **Retained history**.
2. Run a thread normally. The hub captures completed turns, keeps a running
   transcript current, and records sub-agent threads under their parent.
3. Lose the adapter connection. The last captured state stays available and is
   marked partial until the next successful capture.
4. Request an export from the hub API. The hub writes one gzip NDJSON file per
   thread plus a manifest, then clears the message rows and keeps the tombstone.
5. Open **History** in the sidebar or use the history API. The web view lists
   retained threads and renders a read-only transcript; an exported copy also
   offers the gzip download. It never becomes a live harness thread.
6. Turn **Retained history** off to stop new captures. Existing transcripts stay
   until they are deleted.

## Core business rules

1. **Opt-in and hub-wide.** The setting defaults off, is stored with the other hub
   settings, and gates capture only. Existing transcripts remain readable while
   the setting is off.
2. **One public thread identity.** History is keyed by the hub-owned thread UUID,
   not the adapter session ID. The row keeps a denormalized copy of the harness,
   Space, Project, title, model, and location so it survives an adapter removal.
3. **Incremental capture.** The hub reads only messages newer than the retained
   watermark on each settle, marks a running capture `live`, a disconnect
   `partial`, and a completed turn `complete`. A retraction or compaction forces a
   full reconcile.
4. **Sub-agents are history.** Non-fork child threads are captured with their
   parent and root IDs. Hub-created automation and Case-summary threads are
   skipped.
5. **Export is a verified hand-off.** Only complete threads with messages are
   exported. Files are written and hashed before any row is cleared; a failure
   leaves the messages untouched, and a successful clear keeps the tombstone and
   the last-message watermark.

## Edge cases

- **History database unavailable** — the hub still starts; history routes answer
  `503` and capture stays off.
- **Adapter offline** — the last captured state is served and marked partial; a
  reconnect schedules a bounded backfill.
- **Export running** — a second export answers `409` instead of racing the clear.
- **Nothing to export** — an empty selection answers `409`; no empty file is
  written.
- **Export write fails** — the export record becomes failed, partial files are
  removed, and message rows are not cleared.
- **Export file missing** — a tombstone whose file is gone answers `410`; the
  record is kept so the owner can delete it.
- **Very long transcript** — capture stops at a bounded page count and records
  `truncated` instead of silently claiming a complete transcript.
- **Thread deleted** — the hub deletes its retained rows. An exported file is a
  separate artifact and is not removed by the thread delete.

## Out of scope

- LLM analysis, insights, flags, or a self-healing loop
- Automatic export or automatic clearing
- Importing an exported transcript back into the live database
- Encryption at rest beyond the hub data-directory permissions
- Per-user history scoping or per-device opt-in

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Settings: `history.enabled`, default `false`, exposed in the panel's Network
  view as **Retained history**.
- API: `GET /v1/history/threads`, `GET /v1/history/threads/:threadID`,
  `GET /v1/history/threads/:threadID/messages`,
  `DELETE /v1/history/threads/:threadID`, `POST /v1/history/export`,
  `GET /v1/history/exports`, `GET /v1/history/exports/:exportID`, and the
  per-thread or combined download routes.
- Storage: `<dataDir>/history.db` with `history_threads`, `history_messages`,
  `history_exports`, and `history_export_threads`; exports live under
  `<dataDir>/history/exports/<exportID>/` as `manifest.json` and
  `threads/<threadID>.jsonl.gz`.
- Capture reuses the shared harness event hub and the adapter message API. A
  settle usually reads one newest-first page and stops at the retained message ID.
- The public thread shape carries a `history` marker with status, capture time,
  truncation, export ID, and message count.
- Related: [thread lifecycle](lifecycle.md), [thread list](index.md),
  [panel controls](../panel/controls.md), and [capabilities](../capabilities.md).

</details>
