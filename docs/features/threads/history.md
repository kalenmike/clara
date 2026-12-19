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
Saved threads stay discoverable from the web client's hub-backed **History**
destination even when adapters or live thread lists are unavailable.

## Core business rules

1. **Opt-in, hub-wide.** `history.enabled` lives in the hub database, defaults
   off, and is changed through the authenticated hub controls. Turning it off
   stops capture without deleting existing transcripts.
2. **Archive sealing is age-based and idempotent.** The daily maintenance job
   seals the active segment of history segments whose live Clara thread has
   been archived for `history.archiveSealDays` days (default 30, 0 disables).
   It reads the existing `clara_threads.archived_at` marker rather than a
   second archive state. Sealed segments stay gzip-compressed; unarchiving
   never decompresses or rewrites them, and the next append starts a new active
   segment.
3. **Retention is opt-in and conservative.** `history.retentionDays` defaults
   to 0 (disabled). When set, the maintenance pass removes saved logs and
   capture metadata whose last history update is older than the age using the
   same tombstone and hidden-trash cleanup as thread deletion. Live Clara
   threads are untouched. Clear controls can also remove all saved history or
   one thread's history without deleting live threads.
4. **Maintenance status is bounded.** The maintenance table records only the
   last run timestamp, status, error, and counts; it never stores message
   bodies.
5. **Capture is separate from reading.** The ingest lane reads canonical
   adapter messages from events, polling, and reconnect backfill. The read lane
   reads only the log. An enabled transcript read never calls or falls back to
   an adapter.
6. **Messages are immutable.** Normal live and settle captures find the last
   known message and append only its proven newer suffix. Backfill, reconnect,
   manual, compaction, and a missing or changed anchor reconcile a complete
   bounded adapter snapshot. A divergent history appends missing message
   records and a replace operation that selects the current view; old records
   remain available as superseded history.
7. **Partial snapshots never cause rewrite.** A truncated, stalled, or
   incomplete snapshot is recorded as an incomplete capture and leaves the
   previous log untouched. Empty history is distinct from an uncaptured or
   incomplete history in the message response.
8. **Only capture metadata is in SQLite.** The hub database keeps thread
   identity and the history setting, plus timestamp, status, gap, and digest
   metadata. Message bodies stay in per-thread segmented NDJSON files keyed by
   the hub public thread ID.
9. **Thread IDs are required.** `clara_threads.id` is `NOT NULL`; upgrading
   backfills any missing public IDs before rebuilding the table.

## User flow

1. Open the hub panel's **Network → Connections** and turn on **Retained thread
   history**.
2. The hub backfills known online threads and captures new activity. Until a
   thread's first capture completes, an enabled read returns a pending history
   marker rather than an empty conversation.
3. Open or reload a thread. Its transcript pages come from the hub log and work
   without the adapter being reachable.
4. Choose **History** in the sidebar icon links (or the navigation drawer) to
   browse hub-captured threads without contacting an adapter. Each row shows its
   title or **Untitled thread**, capture state, update time, message count, and
   latest preview. Opening a row goes to the normal thread chat route; a thread
   whose Space is unknown falls back to the active Space or the root start view.
5. While a thread's first capture is pending, the transcript says **Importing
   saved history** instead of showing an empty conversation; the chat view polls
   briefly and then leaves a manual **Refresh** control. Incomplete history,
   gaps, and capture errors show **Saved history is incomplete** with the gap and
   error detail alongside whatever transcript was captured.
6. With retained history active, the thread header's ellipsis menu opens
   **Retained records…**, a read-only panel that reads every immutable log record
   including rows marked **Superseded**. Superseded rows are clearly distinct,
   page separately, and never enter the live chat state or current transcript.
7. Turn the setting off. Reads immediately use the adapter again, capture
   stops, and existing logs remain on disk; the History destination and
   retained records remain readable from the hub log.
8. In the same hub history controls, set archived-days sealing (0 disables), a retention age in
   days (0 keeps history indefinitely), or clear saved history for all threads or one thread without deleting live Clara threads.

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
- **Crash during seal or clear** — the next maintenance pass or service start recovers the
  interrupted manifest seal or finishes the hidden-trash delete.
- **History disabled** — turning capture off still retains logs; only explicit clear or configured retention removes them.

## Out of scope

- Browser-based message search across saved transcripts
- CLI controls for the hub setting

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Settings: `history.enabled`, `history.archiveSealDays` (default 30, 0
  disables), and `history.retentionDays` (default 0, disabled), exposed through
  `AgentSettings.history`, `SettingsStore.getHistoryPolicy()`, and panel
  control `POST /panel/api/v1/history` (`enabled`, `archiveSealDays`,
  `retentionDays`).
- Clear controls: panel `POST /panel/api/v1/history/clear` with an optional
  `{ "threadID": "..." }`, or `DELETE /panel/api/v1/history` and
  `DELETE /panel/api/v1/history/threads/:threadID`; hub API `DELETE
/v1/history` and `DELETE /v1/history/threads/:threadID`.
- Logs: `<dataDir>/history/threads/<public thread ID>/` with manifests and
  append-only segments. Sealed segments may be gzip-compressed and are read
  without unpacking them in place.
- Capture metadata: `history_threads` in the hub database; no message content.
- Maintenance status: `history_maintenance` stores last run, status, error, and
  counts only; it never stores message bodies. The service schedules a pass on
  start and daily while running, and the panel reports the last status.
- Reads: `GET /v1/threads/:threadID/messages` returns the existing page shape
  plus optional `history: { source: 'log', status, gap?, lastError?, lastCaptureAt? }`.
  `GET /v1/threads/:threadID/context` uses the current log view. The explicit
  `view=all` (or `includeSuperseded=true`) query pages immutable records and
  marks non-current rows with `superseded: true`.
- List: `GET /v1/history/threads` returns hub metadata and log manifests
  without calling an adapter; the web client reads it through
  `client.history.threads()` and keys it under `queryKeys.historyThreads`.
- Web: `/history` is the saved-history destination, linked from the sidebar
  **History** icon. `features/history/` holds list, route, and retained-record
  helpers; `components/chat/history-state-notice.tsx` surfaces pending and
  incomplete captures; `components/history/retained-records-panel.tsx` renders
  the read-only `view=all` sheet without hydrating `chatStore`.
- Log core: `apps/hub/server/src/history/log/`; reconciliation and capture:
  `apps/hub/server/src/history/`.
- Related: [threads](index.md), [panel controls](../panel/controls.md).

</details>
