---
title: Case management
description: Optional hub-owned Cases that summarize and track primary threads.
---

# Case management

## Summary

Case management is an optional, hub-owned feature that turns each primary
Thread into a **Case**: a durable record of the work, its current executive
summary, and its plan completion. The hub owns all lifecycle, summary, and plan
logic; clients only read the hub API. See [Capabilities](capabilities.md).

## User flow

1. The owner enables **Case management** in the hub panel's **Settings** view and
   chooses the summarizer: **Same as thread** (default) or a fixed paired
   adapter and provider/model, including a local model. Optional thresholds set
   when a draft activates and how often summaries run.
2. Creating a primary thread creates a draft Case immediately, before the
   thread has a title.
3. When the title arrives, the Case title, links, and plan snapshot update
   deterministically.
4. The Case becomes active when the primary thread reaches the configured user
   turn threshold or switches from Plan to Act. Until then it stays draft.
5. An active Case updates deterministically when plans change, and receives a
   debounced LLM summary after the configured number of assistant messages or
   when completed plan items increase. Closing an active Case requests an outcome
   revision; reopening an active Case requests a current revision.
6. Activity always opens on **Cases**; the raw thread view is the **Threads**
   tab. Cases lists the last active Space or every Space, defaults to Active,
   filters by status, and shows summary and primary-plan completion. Disabled
   Case management leaves an empty list that points to the hub panel.
7. Opening a Case shows intent, current-state, and outcome summaries, the
   primary plan, notes, summary timeline, subthread cards, and tracker steps.
8. Case actions refresh the stored plan, request a plan update from the primary
   thread, close or reopen the Case, and delete it. Closing archives all linked
   threads; reopening restores them. Deleting the primary thread deletes the
   Case, and deleting a Case deletes all linked threads after confirmation.

## Core business rules

1. **The hub is the only implementation.** Case records, settings, triggers,
   summaries, plan aggregation, and lifecycle actions live in the hub; clients
   retrieve through the hub API and never derive Case state. The enable toggle,
   summarizer target, and thresholds are shared hub settings, not per-device.
2. **The primary thread is the lifecycle authority.** A primary thread is a
   top-level, human-owned Thread; subthreads, forks, and automation threads are
   not primary. A draft becomes active on the configured user-turn threshold or
   Plan→Act. A Case closes when its primary thread is archived and reopens when
   it is unarchived; a draft that is archived and reopened returns to draft until
   it activates, including after a hub restart. Archive and unarchive cascade to
   every linked thread, while a subthread change affects only its card. Deleting
   the primary thread deletes the Case and its tree.
3. **Deterministic and LLM updates stay separate.** The hub deterministically
   maintains the Case ID, title, status, Space/Project, links, plan snapshots,
   completion rate, notes, and timestamps. Status is `draft`, `active`, or
   `closed`; stage is `created`, `tracking`, `summarizing`, or `closed`, though
   the hub writes all but `summarizing`. The LLM writes only a structured
   revision and never overwrites notes, titles, completion, or links; the Case
   ID is stable for the primary harness and thread.
4. **Summaries are structured and isolated.** The hub creates a hidden
   automation thread on the configured target in Plan mode and with deny-all
   permissions, sends the transcript and JSON schema, validates the answer, then
   deletes or archives the thread. OpenCode and Claude enforce that read-only
   access; Pi does not enforce permission payloads, so the prompt guard is its
   fallback. The hub marks the thread locally, keeping it out of Activity, panel
   threads, push, and Case tracking. A target failure raises a warning and pauses
   summaries until the settings change or a retry runs; it never falls back. An
   invalid response is not a target failure: the raw revision and summary error
   stay on that Case and summaries continue. Summaries are debounced by content
   hash and limited to one in flight per Case.
5. **Cases own their thread tree for close and delete.** Closing a Case archives
   every linked thread; deleting it deletes them all. Both require confirmation
   and report partial failures. Close or reopen can be retried; a failed delete
   is retried by deleting again, not through the retry action. Cases is always
   the default Activity tab; Threads stays raw.

## Edge cases

- **No title yet** — the Case stays draft with the temporary label **Untitled
  case**; the title updates deterministically when the harness reports it.
- **No plan or only cancelled items** — completion rate is **No plan**, never 0%;
  cancelled items are excluded from the completion-rate denominator.
- **Threshold never reached** — the Case stays draft and receives no mid-work
  summaries.
- **Configured adapter offline or model missing** — a hub warning names the
  failure; summaries pause until the target settings change or a retry runs.
  Existing Cases stay readable.
- **Invalid summary JSON** — retry once with the validation error, then store the
  raw response as an invalid revision and a summary error on the Case. It does
  not raise the panel warning or pause other summaries.
- **Subthread archived, reopened, or deleted** — the Case status does not change;
  only that card changes.
- **Primary thread reopened** — a closed Case becomes active again; a draft
  returns to draft until it activates.
- **Close or delete partially fails** — the Case remains with an error, failed
  threads stay listed, and close or reopen can be retried. A failed delete is
  retried by deleting again. A duplicate close or reopen returns the current
  Case; a delete while another Case action runs returns `409 case_busy`.
- **Case management disabled** — no new Cases or summary jobs, drafts do not
  activate, and lifecycle transitions stop; existing Cases remain readable.
  Re-enabling starts with new primary threads.
- **Linked thread deleted** — a subthread delete removes only its card; a primary
  delete removes the Case and every linked thread.

## Out of scope

- Coupling Cases to orchestration, engine packages, or the pipeline DSL
- Referencing a Case ID from a new session (reserved for later)
- Backfilling Cases for threads created before the feature was enabled
- Manual status changes, manual summary editing, or cross-Space sharing
- Sending user notes to the summarizer by default

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Settings: hub panel stores `cases.enabled`, `cases.target` (`thread` or
  `fixed`), adapter/provider/model when fixed, `cases.userTurnThreshold` (3),
  `cases.assistantMessageInterval` (10), and `cases.minSummaryIntervalMs` (120000).
- Hub API: list `GET /v1/cases?space=&status=&limit=`, read
  `GET /v1/cases/:caseID`, notes `PATCH .../notes`, plans
  `POST .../plans/refresh` (no body or `{ threadID }`) and `.../plans/request`,
  lifecycle `POST .../close`, `.../reopen`, `.../retry`, and `DELETE ...`.
  `retry` handles close, reopen, and summary; a delete step returns 400
  `invalid_step`, so repeat the DELETE. A delete or primary-thread delete while
  another Case action runs returns 409 `case_busy`. The list defaults to active;
  clients ask for draft, closed, or all statuses separately.
- DTOs in `@clara/api-contract`: `ClaraCaseSummary`, `ClaraCaseDetail`,
  `ClaraCaseThread`, `ClaraCaseRevision`, `ClaraCaseStep`; revision kind is
  `intent`, `current`, or `outcome`; link role is `root`, `subthread`, or `related`.
- Data: `clara_cases`, `clara_case_threads`, `clara_case_revisions`, and
  `clara_case_steps` in `clara.db`; plan snapshots and completion are
  deterministic, and revisions hold validated or raw JSON with `applied`/`invalid`.
- Events: the hub watches harness `thread.created`, `thread.renamed`,
  `thread.mode.selected`, `thread.archived`, `thread.unarchived`,
  `thread.deleted`, and the thread settle events; plan changes are read from the
  refreshed transcript snapshot.
- Summarizer: hub-marked hidden thread in Plan mode, deny-all where supported,
  prompt guard otherwise; one prompt per revision, one validation retry, strict
  JSON schema, no harness tools, deleted or archived after use, and debounced by
  content hash and thresholds.
- Clients render only hub API data; no client calculates Case state.
- Related: [Threads](threads/index.md), [Activity](threads/activity.md),
  [Panel controls](panel/controls.md), [Capabilities](capabilities.md).

</details>
