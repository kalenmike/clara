---
title: Retained history
description: Opt-in hub capture, retained records, and offline transcript fallback.
sidebar_position: 5
---

# Retained history

## Summary

Retained history is a hub-wide opt-in setting that records settled thread
messages in an append-only log on the hub. Normal transcript reads are
adapter-first and paginate the newest page then older pages by cursor; while the
setting is enabled, the folded log serves explicit retained-record views
(`view=all`), offline or error fallback reads, and context reads, so saved
history keeps working when an adapter is offline. While it is disabled, no
capture runs and reads use the adapter only. When a thread list cannot be read
from adapters and history is enabled, saved threads stay connected to the normal
Space and Project thread lists; there is no separate History page.

## Core business rules

1. **Opt-in, hub-wide.** `history.enabled` lives in the hub database, defaults off, and is changed through the authenticated hub controls. Turning it off stops capture without deleting existing transcripts.
2. **Archive sealing is age-based and idempotent.** The daily maintenance job seals the active segment of history segments whose live Clara thread has been archived for `history.archiveSealDays` days (default 30, 0 disables). It reads the existing `clara_threads.archived_at` marker rather than a second archive state. Sealed segments stay gzip-compressed; unarchiving never decompresses or rewrites them, and the next append starts a new active segment.
3. **Retention is opt-in and conservative.** `history.retentionDays` defaults to 0 (disabled). When set, the maintenance pass removes saved logs and capture metadata whose last history update is older than the age using the same tombstone and hidden-trash cleanup as thread deletion. Live Clara threads are untouched. Clear controls can also remove all saved history or one thread's history without deleting live threads, and deleting a Project with its threads erases the saved history of every thread that belongs only to it.
4. **Maintenance status is bounded.** The maintenance table records only the last run timestamp, status, error, and counts; it never stores message bodies.
5. **Capture is separate from reading and event-driven.** Capture follows live harness events (thread creation, live and settle turn events, compaction, and missing or changed anchors), manual refresh, and fork seeding. Normal startup and reconnect do not backfill or reconcile every known thread; the internal/test-only `backfillOnStart` option can request that pass and is not exposed to users. Normal transcript reads are adapter-first: `GET /v1/threads/:threadID/messages` asks the adapter for the newest page, then cursor-pages older messages. While history is enabled, the log serves explicit retained-record views (`view=all`/`includeSuperseded=true`), fallback reads when the adapter is offline or fails, and context reads; a log-backed read reports pending, ready, or incomplete history metadata and never silently calls an adapter. An uncaptured thread whose persisted signal is `last: 'none'` is an empty draft, so it reports ready with no messages instead of pending.
6. **Messages are immutable.** Normal live and settle captures find the last known message and append only its proven newer suffix. Explicit capture, compaction, and a missing or changed anchor reconcile a complete bounded adapter snapshot. A divergent history appends missing message records and a replace operation that selects the current view; old records remain available as superseded history.
7. **Partial snapshots never cause rewrite.** A truncated, stalled, or incomplete snapshot is recorded as an incomplete capture and leaves the previous log untouched. Empty history is distinct from an uncaptured or incomplete history.
8. **Only capture, display, and list metadata is in SQLite.** The hub database keeps thread identity, display/routing metadata when threads are seen (latest adapter title beside any user title override, Space/Project/location/harness identifiers, directory, and timestamps), the history setting, a snapshot of that metadata with timestamp, status, gap, and digest capture state, and a small list projection with a fallback title and latest-message preview written at capture time. Message bodies stay in per-thread segmented NDJSON files keyed by the hub public ID; the projection is bounded display metadata, not a transcript store.
9. **Thread IDs are required.** `clara_threads.id` is `NOT NULL`; upgrading backfills any missing public IDs before rebuilding the table.
10. **Titles and previews stay readable without scanning logs.** A user title override wins over the latest adapter-provided title. When neither exists for a captured thread, the listing uses the fallback title from the first user message that capture persisted in the small list projection, which also carries the latest-message preview; it does not invent a title when no message is saved. Listing never folds a transcript log to compute these values. A legacy single-thread saved lookup may derive its fallback title from that thread's own log when the projection is absent, reading only that thread's manifest and log and never scanning another thread.
11. **One normal thread list.** Online `GET /v1/threads` returns adapter thread names and metadata overlaid with hub metadata and optional inline `signals`; it never merges saved history rows, reads manifests or logs, or fetches messages or forms for grouping on success. When the adapter list request fails and history is enabled, the hub serves saved hub rows for the same Space/Project filters, carrying a saved/offline marker and capture state, and never claims a live running state. Saved-thread listing is metadata-only and filter-first: it uses hub metadata, manifest presence, and the persisted projection without folding transcript logs, and a list read never mutates history metadata. Inline signals are persisted in hub thread metadata and updated from turn and form events, user prompts, and the newest message page loaded on open; old threads without a summary keep the Attention fallback until opened or observed, and no message fetch runs on load to backfill them. Live sidebar updates come from the existing event stream through `/v1/events`: only turn-boundary, form, and metadata events refresh or invalidate the list, while token, delta, and tool-progress events do not.
12. **Reconciliation is event-driven and offline-safe.** Automatic reconciliation of every known thread is not part of normal startup or reconnect; captures are event-driven, manual, or explicit, with an internal/test-only `backfillOnStart` option. When reconciliation runs it is deduplicated per harness across reconnects, so concurrent connection changes do not restart the same pass. Queued captures that cannot run because an adapter goes offline stay pending and are retried on reconnect instead of being marked failed.

## User flow

1. Open the hub panel's **Plugins → Retained thread history** and turn it on, or run `clara history set on`.
2. The hub captures new activity as threads are created and run; it does not backfill every known thread on startup. Sidebar mailbox summaries update from live events and the newest page loaded on open, while older threads without a summary wait in Attention. A log-backed read for a thread whose first capture is pending returns a pending history marker rather than an empty conversation.
3. Open or reload a thread. Clara requests the newest page from the adapter first and cursor-pages older messages; if the adapter is offline or fails while history is enabled, the transcript pages come from the hub log and keep working without the adapter.
4. Browse the normal sidebar thread list for the Space. When the adapter list request fails and history is enabled, saved hub threads appear in their Space/Project with a **Saved** flag, title (override, adapter title, or first-message fallback), update time, and capture state. Opening a row goes to the normal thread chat route; while its adapter is unreachable, the transcript is read from the log. There is no separate History destination or page.
5. While a log-backed read is waiting for a thread's first capture, the transcript says **Importing saved history** instead of showing an empty conversation; the chat view polls briefly and then leaves a manual **Refresh** control that asks the hub to capture again. Incomplete history, gaps, and capture errors show **Saved history is incomplete** with the gap and error detail alongside whatever transcript was captured.
6. Forking with history active seeds the child log from the parent's committed view before returning, so the branch opens immediately; message forks keep only the boundary prefix, and the hub reconciles with the adapter afterward.
7. With retained history active, **Retained records…** in the right panel's Thread info → Details opens a read-only panel that reads every immutable log record including rows marked **Superseded**. Superseded rows are clearly distinct, page separately, and never enter the live chat state or current transcript.
8. Turn the setting off. Normal reads immediately use the adapter only, capture stops, saved-row fallback and retained-record or context log reads stop, and existing logs remain on disk.
9. In the same hub history controls in settings, set archived-days sealing (0 disables), a retention age in days (0 keeps history indefinitely), or clear saved history for all threads or one thread without deleting live Clara threads.

## Edge cases

- **Draft with no messages** — a failed adapter read shows the normal draft view, because there is nothing to import. A thread created with an existing transcript can look empty until its first capture or page read if its adapter drops first.
- **Adapter offline while enabled** — fallback reads serve the last committed log state; capture resumes from later live events or manual **Refresh**. A manual capture requested while offline stays pending and is retried on reconnect; normal startup does not enqueue a backfill pass.
- **Adapter goes offline mid-reconciliation** — captures already queued for an explicit pass that cannot run stay pending and retry when the adapter reconnects instead of every thread being marked failed.
- **Older saved row captured before the list projection** — listing uses hub metadata and manifest presence without folding the log; the fallback title and latest-message preview appear when the next capture writes the projection.
- **Fork without a ready parent log** — the fork still returns immediately and queues a prioritized capture; a brief empty adapter copy never hides seeded rows.
- **Anchor missing or changed** — ingestion escalates to a full bounded snapshot; a changed or rewritten history becomes an operation, not an edit to old records.
- **Very long transcript** — full snapshots have a page bound and report truncation instead of inferring deletions.
- **Thread deleted** — history cleanup runs even while capture is disabled, using a tombstone and hidden-trash rename so restart finishes an interrupted delete.
- **Log file missing or corrupt** — a log-backed read (offline/error fallback, context, or explicit `view=all`) reports incomplete history with an error instead of silently consulting the adapter.
- **Crash during seal or clear** — the next maintenance pass or service start recovers the interrupted manifest seal or finishes the hidden-trash delete.
- **History disabled** — turning capture off still retains logs on disk; only explicit clear or configured retention removes them, and reads no longer consult them.

## Out of scope

- Browser-based message search across saved transcripts
- Editing saved transcript files directly on disk

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Settings: `history.enabled`, `history.archiveSealDays` (default 30, 0 disables), and `history.retentionDays` (default 0, disabled), exposed through `AgentSettings.history`, `SettingsStore.getHistoryPolicy()`, hub API `GET/PATCH /v1/history/settings` (`enabled`, `archiveSealDays`, `retentionDays`), and CLI `clara history [set]`.
- Clear controls: hub API `DELETE /v1/history` and `DELETE /v1/history/threads/:threadID`; CLI `clara history clear [--thread <threadID>] [--yes]`. The retired `/panel/api/v1/history*` routes return `404`.
- Capture triggers: live harness events (thread creation, live/settle turn events, compaction, and missing or changed anchors), manual `POST /v1/history/threads/:threadID/capture` refresh, and fork seeding/priority capture. Normal startup and reconnect do not backfill or reconcile every known thread; `backfillOnStart` is internal/test-only and not exposed to users.
- Logs: `<dataDir>/history/threads/<public thread ID>/` with manifests and append-only segments. Sealed segments may be gzip-compressed and are read without unpacking them in place.
- Thread metadata: `clara_threads` stores the hub public ID, latest adapter title beside `title_override`, Space/Project/location/harness routing IDs, directory, harness project key, adapter timestamps, and the lightweight mailbox summary (`signals`). `history_threads` snapshots that display/routing metadata with capture state and the small fallback-title/latest-preview list projection written at capture time so saved rows survive adapter removal; neither table stores full transcripts. List reads use this metadata and on-disk manifest presence without folding logs and without writing history metadata.
- Maintenance status: `history_maintenance` stores last run, status, error, and counts only; it never stores message bodies. The service schedules a pass on start and daily while running, and the panel reports the last status.
- Reads: normal `GET /v1/threads/:threadID/messages` is adapter-first, returning the newest page then cursor pages for older messages; while retained history is enabled it falls back to the folded log when the adapter is offline or the request fails. The explicit `view=all` (or `includeSuperseded=true`) query reads the log's immutable records and marks non-current rows with `superseded: true`. `GET /v1/threads/:threadID/context` uses the current log view while history is enabled. Log-backed reads include `history: { source: 'log', status, gap?, lastError?, lastCaptureAt? }`. Direct `GET /v1/threads/:threadID` falls back to the saved `ClaraThread` shape when its adapter is offline or gone; the single saved lookup reads only that thread's own manifest and, for a legacy fallback title, its own log.
- List: `GET /v1/threads` is metadata-only. Online adapter results are overlaid with hub metadata and optional inline `signals` (`last`, `awaitingInput`, `lastError`, `planReply`) and are not merged with saved rows; the list does not read manifests or logs or fetch messages or forms. When the adapter list request fails while history is enabled, the hub serves saved hub rows for the same Space/Project filters with `saved: true` plus `history` capture metadata, keeping archive, search, and limit filtering without folding logs or mutating history metadata. `GET /v1/history/threads` remains as an internal/fallback listing API; it is not presented as a second thread list. The web client reads it only as a direct-link fallback through `useHistoryThreadLookup`.
- Signals: `clara_threads.signals_json` persists each thread's lightweight mailbox summary. The hub updates it from live harness turn and form events, user prompts, and the newest message page loaded on open; `GET /v1/threads/signals?threads=id@updated,...` remains a wire-compatible batch read of that persisted summary and omits unknown or summary-less threads. Old threads without a summary keep the Attention fallback until opened or observed, and no message fetch runs on list load to backfill them.
- Web: the normal sidebar list renders saved fallback rows with a **Saved** flag; `features/history/` keeps direct-link fallback helpers and the retained record reader; `components/chat/history-state-notice.tsx` surfaces pending and incomplete log-backed reads; `components/history/retained-records-panel.tsx` renders the read-only `view=all` sheet without hydrating `chatStore`. Live sidebar updates use `/v1/events`: only turn-boundary, form, and metadata events invalidate the thread list, while token, delta, and tool-progress events do not. The standalone `/history` page and sidebar destination are removed; old `/history` links redirect to the workspace.
- Log core: `apps/hub/server/src/history/log/`; reconciliation and capture: `apps/hub/server/src/history/`.
- Related: [threads](index.md), [panel controls](../panel/controls.md).

</details>
