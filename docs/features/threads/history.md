---
title: Retained history
description: Opt-in hub capture and log-backed transcript reads.
sidebar_position: 5
---

# Retained history

## Summary

Retained history is a hub-wide opt-in setting that records settled thread
messages in an append-only log on the hub. While it is enabled, transcript
reads come only from that log, so they keep working when an adapter is offline.
While it is disabled, no capture runs and reads continue to use the adapter.

## Core business rules

1. **Opt-in, hub-wide.** `history.enabled` lives in the hub database, defaults
   off, and is changed through the authenticated hub controls. Turning it off
   stops capture without deleting existing transcripts.
2. **Capture is separate from reading.** The ingest lane reads canonical
   adapter messages from events, polling, and reconnect backfill. The read lane
   reads only the log. An enabled transcript read never calls or falls back to
   an adapter.
3. **Messages are immutable.** Normal live and settle captures find the last
   known message and append only its proven newer suffix. Backfill, reconnect,
   manual, compaction, and a missing or changed anchor reconcile a complete
   bounded adapter snapshot. A divergent history appends missing message
   records and a replace operation that selects the current view; old records
   remain available as superseded history.
4. **Partial snapshots never cause rewrite.** A truncated, stalled, or
   incomplete snapshot is recorded as an incomplete capture and leaves the
   previous log untouched. Empty history is distinct from an uncaptured or
   incomplete history in the message response.
5. **Only capture metadata is in SQLite.** The hub database keeps thread
   identity and the history setting, plus timestamp, status, gap, and digest
   metadata. Message bodies stay in per-thread segmented NDJSON files keyed by
   the hub public thread ID.

## User flow

1. Open the hub panel's **Network → Connections** and turn on **Retained thread
   history**.
2. The hub backfills known online threads and captures new activity. Until a
   thread's first capture completes, an enabled read returns a pending history
   marker rather than an empty conversation.
3. Open or reload a thread. Its transcript pages come from the hub log and work
   without the adapter being reachable.
4. Turn the setting off. Reads immediately use the adapter again, capture
   stops, and existing logs remain on disk.

## Edge cases

- **Adapter offline while enabled** — reads serve the last committed log state;
  capture resumes and reconciles on reconnect.
- **Anchor missing or changed** — ingestion escalates to a full bounded
  snapshot; a changed or rewritten history becomes an operation, not an edit to
  old records.
- **Very long transcript** — full snapshots have a page bound and report
  truncation instead of inferring deletions.
- **Thread deleted** — history cleanup runs even while capture is disabled,
  using a tombstone and hidden-trash rename so restart finishes an interrupted
  delete.
- **Log file missing or corrupt** — an enabled read reports incomplete history
  with an error instead of silently consulting the adapter.

## Out of scope

- A separate history browser or superseded-message screen
- Scheduled archive compression, retention, and manual deletion UI
- Search across saved transcripts
- CLI controls for the hub setting

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Setting: `history.enabled`, exposed as `AgentSettings.history` and panel
  control `POST /panel/api/v1/history`.
- Logs: `<dataDir>/history/threads/<public thread ID>/` with manifests and
  append-only segments. Sealed segments may be gzip-compressed and are read
  without unpacking them in place.
- Capture metadata: `history_threads` in the hub database; no message content.
- Reads: `GET /v1/threads/:threadID/messages` returns the existing page shape
  plus optional `history: { source: 'log', status, gap?, lastError?, lastCaptureAt? }`.
  `GET /v1/threads/:threadID/context` uses the current log view.
- Log core: `apps/hub/server/src/history/log/`; reconciliation and capture:
  `apps/hub/server/src/history/`.
- Related: [threads](index.md), [panel controls](../panel/controls.md).

</details>
