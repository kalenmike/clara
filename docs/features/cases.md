---
title: Case management
description: Optional hub-owned Cases that summarize and track primary threads.
---

# Case management

## Summary

Case management is an optional, hub-owned feature that turns each primary
Thread into a **Case**: a durable record of what the work is, its current
executive summary, and its plan completion. The hub owns all lifecycle,
summary, and plan logic; the web, desktop, panel, and future clients only read
the hub API. This spec defines the required behavior; the feature is not yet
shipped.

## User flow

1. The owner enables **Case management** in the hub panel and chooses the
   summarizer: **Same as thread** (default) or a specific paired adapter and
   provider/model, including a local model.
2. Creating a primary thread creates a draft Case immediately, before the
   thread has a title.
3. When the title arrives, the Case title, links, and plan snapshot update
   deterministically.
4. The Case becomes active when the primary thread reaches the configured user
   turn threshold or switches from Plan to Act. Until then it stays draft.
5. An active Case updates deterministically when plans change, and receives a
   debounced LLM summary after the configured number of assistant messages or
   when a plan item completes.
6. Activity opens on **Cases** when case management is enabled. It lists active
   Cases with the current executive summary and completion rate from the
   primary plan.
7. Opening a Case shows the summary timeline, the full primary plan, an
   editable user-notes section, and one card per linked subthread with its own
   completion rate. A subthread expands to its plan or opens in Chat.
8. Closing a Case archives all linked threads. Reopening the primary thread
   reopens the Case. Deleting the primary thread deletes the Case. Deleting a
   Case deletes all linked threads.

## Core business rules

1. **The hub is the only implementation.** Case records, settings, triggers,
   summaries, plan aggregation, and lifecycle actions live in the hub. The web,
   desktop, panel, TUI, and future clients retrieve Cases through the hub API
   and render them; they never derive Case state. The enable toggle and
   summarizer target are hub settings in the panel, not per-device preferences.
2. **The primary thread is the lifecycle authority.** A primary thread is a
   top-level, human-owned Thread; subthreads, forks, and automation threads are
   not primary. A draft becomes active on the configured user-turn threshold or
   Plan→Act. A Case closes when its primary thread is archived and reopens when
   it is unarchived. Subthread archive, reopen, or delete changes only that
   subthread's card. Deleting the primary thread deletes the Case and every
   linked thread.
3. **Deterministic and LLM updates stay separate.** The hub deterministically
   maintains the Case ID, title, status, Space/Project, thread links, plan
   snapshots, completion rate, notes, and timestamps. The LLM writes only a
   structured summary revision: intent, current state, or close/outcome. It
   never overwrites notes, titles, completion rate, or links. The Case ID is
   deterministic from the primary harness and thread.
4. **Summaries are structured and isolated.** The hub creates a hidden
   automation thread on the configured adapter, sends the transcript, plan, and
   an exact JSON schema, waits for idle, validates the response, and then
   archives or deletes the hidden thread. No summarization tool is installed in
   the harness. A configured adapter or model that fails raises a hub warning
   and pauses summaries; it never silently falls back to another target because
   tokens are spent. Summaries are debounced, deduplicated by content hash, and
   limited to one in flight per Case.
5. **Cases own their thread tree for close and delete.** Closing a Case archives
   every linked thread. Deleting a Case deletes every linked thread. Both
   require confirmation, report partial failures, and remain retryable. The
   Cases list is the default Activity view while enabled; the existing Threads
   view stays available as the raw Inbox/Outbox surface.

## Edge cases

- **No title yet** — the Case stays draft with a temporary label; the title
  updates deterministically when the harness reports it.
- **No plan** — completion rate is **No plan**, never 0%.
- **Cancelled plan items** — excluded from the completion-rate denominator.
- **Threshold never reached** — the Case stays draft and receives no LLM
  summaries.
- **Configured adapter offline or model missing** — a hub warning names the
  failure; summaries pause until the target is fixed. Existing Cases stay
  readable.
- **Invalid summary JSON** — retry once with the validation error, then store the
  raw response and a summary error on the Case.
- **Subthread archived or reopened** — the Case status does not change; its card
  does.
- **Primary thread reopened** — a closed Case becomes active again and resumes
  updates.
- **Close or delete partially fails** — the Case remains with an error, failed
  threads stay listed, and the action can be retried.
- **Case management disabled** — no new Cases or summary jobs; existing Cases
  remain readable. Re-enabling starts with new primary threads.
- **Hidden summary thread** — excluded from Activity, Case links, and case
  tracking; deleted after use, or cleaned up if deletion fails.

## Out of scope

- Coupling Case management to the orchestration engine, engine packages, or
  pipeline DSL
- Referencing a Case ID from a new session (reserved for later)
- Backfilling Cases for threads created before the feature was enabled
- Manual Case status changes, manual summary editing, or sharing Cases across
  Spaces
- Sending user notes to the summarizer by default

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Settings: hub panel stores `cases.enabled`, `cases.adapterId`,
  `cases.provider`, `cases.model`, `cases.userTurnThreshold`, and
  `cases.assistantMessageInterval`; `cases.model` may be the sentinel
  `same-as-thread`.
- Hub API: `GET /v1/cases`, `GET /v1/cases/:caseID`,
  `PATCH /v1/cases/:caseID/notes`, `POST /v1/cases/:caseID/plans/refresh`,
  `POST /v1/cases/:caseID/plans/request`, `POST /v1/cases/:caseID/close`,
  `POST /v1/cases/:caseID/reopen`, and `DELETE /v1/cases/:caseID`.
- Data: `clara_cases`, `clara_case_threads`, `clara_case_revisions`, and
  `clara_case_steps` in `clara.db`. Plan snapshots and completion rates are
  deterministic; revisions hold validated summary JSON and its model/usage.
- Events: the hub watches harness `thread.created`, `thread.renamed`,
  `thread.mode.selected`, `thread.archived`, `thread.unarchived`,
  `thread.deleted`, and plan changes. The existing harness event stream is
  shared rather than duplicated per consumer.
- Summarizer: hidden automation thread on the chosen adapter, one prompt per
  revision, strict JSON schema, no harness tools, debounced by content hash and
  the configured thresholds.
- Clients: Activity renders the Cases and Threads views from the hub API only.
  No web, desktop, or TUI code calculates Case state, completion rate, or
  summary text.
- Related: [Threads](threads/index.md), [Activity](threads/activity.md),
  [Panel controls](panel/controls.md), [Capabilities](capabilities.md).

</details>
