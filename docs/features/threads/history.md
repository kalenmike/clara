---
title: Retained history
description: Opt-in hub capture and log-backed transcript reads.
sidebar_position: 5
---

# Retained history

## Summary

Retained history is a hub-wide opt-in setting that records settled thread
messages in an append-only log on the hub. While it is enabled, transcript reads
come only from that log, so they keep working when an adapter is offline. While
it is disabled, no capture runs and reads continue to use the adapter. Saved
threads stay connected to the normal Space and Project thread lists even when
adapters or live thread lists are unavailable; there is no separate History page.

## Core business rules

1. **Opt-in, hub-wide.** `history.enabled` lives in the hub database, defaults off, and is changed through the authenticated hub controls. Turning it off stops capture without deleting existing transcripts.
2. **Archive sealing is age-based and idempotent.** The daily maintenance job seals the active segment of history segments whose live Clara thread has been archived for `history.archiveSealDays` days (default 30, 0 disables). It reads the existing `clara_threads.archived_at` marker rather than a second archive state. Sealed segments stay gzip-compressed; unarchiving never decompresses or rewrites them, and the next append starts a new active segment.
3. **Retention is opt-in and conservative.** `history.retentionDays` defaults to 0 (disabled). When set, the maintenance pass removes saved logs and capture metadata whose last history update is older than the age using the same tombstone and hidden-trash cleanup as thread deletion. Live Clara threads are untouched. Clear controls can also remove all saved history or one thread's history without deleting live threads.
4. **Maintenance status is bounded.** The maintenance table records only the last run timestamp, status, error, and counts; it never stores message bodies.
5. **Capture is separate from reading.** The ingest lane reads canonical adapter messages from events, polling, and reconnect backfill. The read lane reads only the log. An enabled transcript read never calls or falls back to an adapter.
6. **Messages are immutable.** Normal live and settle captures find the last known message and append only its proven newer suffix. Backfill, reconnect, manual, compaction, and a missing or changed anchor reconcile a complete bounded adapter snapshot. A divergent history appends missing message records and a replace operation that selects the current view; old records remain available as superseded history.
7. **Partial snapshots never cause rewrite.** A truncated, stalled, or incomplete snapshot is recorded as an incomplete capture and leaves the previous log untouched. Empty history is distinct from an uncaptured or incomplete history.
8. **Only capture, display, and list metadata is in SQLite.** The hub database keeps thread identity, display/routing metadata when threads are seen (latest adapter title beside any user title override, Space/Project/location/harness identifiers, directory, and timestamps), the history setting, a snapshot of that metadata with timestamp, status, gap, and digest capture state, and a small list projection with a fallback title and latest-message preview written at capture time. Message bodies stay in per-thread segmented NDJSON files keyed by the hub public ID; the projection is bounded display metadata, not a transcript store.
9. **Thread IDs are required.** `clara_threads.id` is `NOT NULL`; upgrading backfills any missing public IDs before rebuilding the table.
10. **Titles and previews stay readable without scanning logs.** A user title override wins over the latest adapter-provided title. When neither exists for a captured thread, the listing uses the fallback title from the first user message that capture persisted in the small list projection, which also carries the latest-message preview; it does not invent a title when no message is saved. Listing never folds a transcript log to compute these values. A legacy single-thread saved lookup may derive its fallback title from that thread's own log when the projection is absent, reading only that thread's manifest and log and never scanning another thread.
11. **One normal thread list.** When history is enabled, `GET /v1/threads` merges live adapter rows with saved hub rows by public thread ID so each thread appears once. Saved rows missing from adapter results keep their Space/Project filters, render from hub metadata, manifest presence, and the persisted list projection, carry a saved/offline marker and capture state, and never claim a live running state. Saved-thread listing is metadata-only and filter-first: it applies Space, Project, harness, archive, and search filters without folding transcript logs, and a list read never mutates history metadata.
12. **Reconciliation is deduplicated and offline-safe.** Harness reconciliation and reconnect backfill are deduplicated per harness across reconnects, so concurrent connection changes do not restart the same pass. Queued captures that cannot run because an adapter goes offline mid-pass stay pending and are retried on reconnect instead of being marked failed.

## User flow

1. Open the hub panel's **Plugins → Retained thread history** and turn it on.
2. The hub backfills known online threads and captures new activity. Until a thread's first capture completes, an enabled read returns a pending history marker rather than an empty conversation.
3. Open or reload a thread. Its transcript pages come from the hub log and work without the adapter being reachable.
4. Browse the normal sidebar thread list for the Space. When an adapter is offline or removed, saved hub threads still appear in their Space/Project with a **Saved** flag, title (override, adapter title, or first-message fallback), update time, and capture state. Opening a row goes to the normal thread chat route and reads its transcript from the log; there is no separate History destination or page.
5. While a thread's first capture is pending, the transcript says **Importing saved history** instead of showing an empty conversation; the chat view polls briefly and then leaves a manual **Refresh** control that asks the hub to capture again. Incomplete history, gaps, and capture errors show **Saved history is incomplete** with the gap and error detail alongside whatever transcript was captured.
6. Forking with history active seeds the child log from the parent's committed view before returning, so the branch opens immediately; message forks keep only the boundary prefix, and the hub reconciles with the adapter afterward.
7. With retained history active, the thread header's ellipsis menu opens **Retained records…**, a read-only panel that reads every immutable log record including rows marked **Superseded**. Superseded rows are clearly distinct, page separately, and never enter the live chat state or current transcript.
8. Turn the setting off. Reads immediately use the adapter again, capture stops, and existing logs remain on disk; the saved-history listing remains readable from hub metadata and the retained records remain readable from the hub log.
9. In the same hub history controls in settings, set archived-days sealing (0 disables), a retention age in days (0 keeps history indefinitely), or clear saved history for all threads or one thread without deleting live Clara threads.

## Edge cases

- **Adapter offline while enabled** — reads serve the last committed log state; capture resumes and reconciles on reconnect. Queued backfill captures stay pending while the adapter is offline and are retried on reconnect.
- **Adapter goes offline mid-reconciliation** — captures already queued for a pass that cannot run stay pending and retry when the adapter reconnects instead of every thread being marked failed.
- **Older saved row captured before the list projection** — listing uses hub metadata and manifest presence without folding the log; the fallback title and latest-message preview appear when the next capture writes the projection.
- **Fork without a ready parent log** — the fork still returns immediately and queues a prioritized capture; a brief empty adapter copy never hides seeded rows.
- **Anchor missing or changed** — ingestion escalates to a full bounded snapshot; a changed or rewritten history becomes an operation, not an edit to old records.
- **Very long transcript** — full snapshots have a page bound and report truncation instead of inferring deletions.
- **Thread deleted** — history cleanup runs even while capture is disabled, using a tombstone and hidden-trash rename so restart finishes an interrupted delete.
- **Log file missing or corrupt** — an enabled read reports incomplete history with an error instead of silently consulting the adapter.
- **Crash during seal or clear** — the next maintenance pass or service start recovers the interrupted manifest seal or finishes the hidden-trash delete.
- **History disabled** — turning capture off still retains logs; only explicit clear or configured retention removes them.

## Out of scope

- Browser-based message search across saved transcripts
- CLI controls for the hub setting

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Settings: `history.enabled`, `history.archiveSealDays` (default 30, 0 disables), and `history.retentionDays` (default 0, disabled), exposed through `AgentSettings.history`, `SettingsStore.getHistoryPolicy()`, and panel control `POST /panel/api/v1/history` (`enabled`, `archiveSealDays`, `retentionDays`).
- Clear controls: panel `POST /panel/api/v1/history/clear` with an optional `{ "threadID": "..." }`, or `DELETE /panel/api/v1/history` and `DELETE /panel/api/v1/history/threads/:threadID`; hub API `DELETE /v1/history` and `DELETE /v1/history/threads/:threadID`.
- Capture refresh: `POST /v1/history/threads/:threadID/capture` waits for one attempt; fork seeding, `thread.forked` backstops, and priority capture feed it.
- Logs: `<dataDir>/history/threads/<public thread ID>/` with manifests and append-only segments. Sealed segments may be gzip-compressed and are read without unpacking them in place.
- Thread metadata: `clara_threads` stores the hub public ID, latest adapter title beside `title_override`, Space/Project/location/harness routing IDs, directory, harness project key, and adapter timestamps. `history_threads` snapshots that display/routing metadata with capture state and the small fallback-title/latest-preview list projection written at capture time so saved rows survive adapter removal; neither table stores full transcripts. List reads use this metadata and on-disk manifest presence without folding logs and without writing history metadata.
- Maintenance status: `history_maintenance` stores last run, status, error, and counts only; it never stores message bodies. The service schedules a pass on start and daily while running, and the panel reports the last status.
- Reads: `GET /v1/threads/:threadID/messages` returns the existing page shape plus optional `history: { source: 'log', status, gap?, lastError?, lastCaptureAt? }`. `GET /v1/threads/:threadID/context` uses the current log view. The explicit `view=all` (or `includeSuperseded=true`) query pages immutable records and marks non-current rows with `superseded: true`. Direct `GET /v1/threads/:threadID` falls back to the saved `ClaraThread` shape when its adapter is offline or gone; the single saved lookup reads only that thread's own manifest and, for a legacy fallback title, its own log.
- List: `GET /v1/threads` merges adapter results with saved hub rows by public thread ID while history is enabled. Saved rows missing from adapter results include `saved: true` plus `history` capture metadata and keep Space/Project, archive, search, and limit filtering. Saved-thread listing is metadata-only and filter-first: it reads hub metadata and manifest presence, takes title and latest-message preview from the persisted list projection, never folds transcript logs, and does not mutate history metadata on reads. `GET /v1/history/threads` remains as an internal/fallback listing API; it is not presented as a second thread list. The web client reads it only as a direct-link fallback through `useHistoryThreadLookup`.
- Web: the normal sidebar list renders saved rows with a **Saved** flag; `features/history/` keeps direct-link fallback helpers and the retained record reader; `components/chat/history-state-notice.tsx` surfaces pending and incomplete captures; `components/history/retained-records-panel.tsx` renders the read-only `view=all` sheet without hydrating `chatStore`. The standalone `/history` page and sidebar destination are removed; old `/history` links redirect to the workspace.
- Log core: `apps/hub/server/src/history/log/`; reconciliation and capture: `apps/hub/server/src/history/`.
- Related: [threads](index.md), [panel controls](../panel/controls.md).

</details>
