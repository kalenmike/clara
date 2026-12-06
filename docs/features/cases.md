---
title: Case management
description: Optional hub-owned Cases that summarize and track primary threads, including manual drafts created before a thread.
---

# Case management

## Summary

Case management is an optional, hub-owned feature that turns each primary
Thread into a **Case**: a durable record of the work, its summary, and plan
completion. A Case can also start as a **Draft** with a Project, title, and
notes before a thread. The hub owns lifecycle, summary, and plan logic.

## User flow

1. The owner enables **Case management** in the hub panel's **Settings** view,
   chooses a summarizer, and may change the activation and summary thresholds.
2. Activity opens on **Cases** for the active Space with no Space selector.
   **New case** shows the fixed Space, requires a Project, and takes an optional
   title and notes; it creates a **Draft** with no thread.
3. A Draft can be opened to edit notes or delete it, with no plans, summaries,
   or close/reopen lifecycle until a thread is attached and **Start thread** runs.
4. Start thread uses the Case's Project locations and asks for a harness and
   model only when needed. The new thread opens with the Case notes prefilled in
   the unsent composer; nothing sends automatically.
5. The thread adopts the Case, keeping its ID and notes and merging any
   auto-created Case; a primary thread still creates a draft Case before its title.
6. The Case activates on the configured user-turn threshold or Plan→Act; until
   then it stays Draft.
7. Active Cases update deterministically on plan changes and receive debounced
   summaries. Closing requests an outcome revision; reopening an active Case
   requests a current revision.
8. The status filter defaults to **All**, is remembered on the device, and lists
   active Cases first. A Case page shows summaries, plan, notes, timeline,
   subthreads, and steps, with plan refresh/request, close, reopen, and delete.
   While Case management is on, a linked thread's header shows a Case icon that
   opens the Case.

## Core business rules

1. **The hub is the only implementation.** Case records, settings, drafts,
   triggers, summaries, plans, and lifecycle actions live in the hub; clients
   read its API, never derive state, and see `caseID` and `casesEnabled` there.
2. **The primary thread is the lifecycle authority.** A primary thread is a
   top-level, human-owned Thread; subthreads, forks, and automation threads are
   not primary. A manual Draft has no lifecycle until **Start thread** attaches a
   primary thread; attaching keeps the Case ID and notes, merges an auto-created
   Case, and a Case holds one primary thread. A draft activates on the user-turn
   threshold or Plan→Act. A Case closes and reopens with its primary thread's
   archive state; an archived draft returns to draft until it activates, even
   after a restart. Archive and unarchive cascade to linked threads; a subthread
   change affects only its card. Deleting the primary thread deletes the tree.
3. **Deterministic and LLM updates stay separate.** The hub maintains the Case
   ID, title, status, Space/Project, links, plan snapshots, completion, notes, and
   timestamps. A manual Draft stores Space, Project, title, and notes with no
   harness or thread; its request stays empty until the first user message.
   Status is `draft`, `active`, or `closed`; stage is `created`, `tracking`,
   `summarizing`, or `closed`, and the hub writes all but `summarizing`. The LLM
   writes only a structured revision and never overwrites notes, titles,
   completion, or links. Notes are planning material, never sent to the
   summarizer by default; the first user message supplies the request.
4. **Summaries are structured and isolated.** The hub creates a hidden
   automation thread in Plan mode with deny-all permissions where supported,
   sends the transcript and JSON schema, validates the answer, then deletes or
   archives the thread. OpenCode and Claude enforce read-only access; Pi relies
   on the prompt guard. The thread stays out of Activity, panel threads, push,
   and Case tracking. A target failure raises a warning and pauses summaries
   until settings change or a retry runs; it never falls back. Invalid responses
   stay on that Case without pausing others. Summaries are debounced by content
   hash and limited to one in flight per Case.
5. **Cases own their thread tree and scope.** Closing archives every linked
   thread and deleting deletes them all; both confirm first and report partial
   failures. Close or reopen can be retried, but a failed delete is retried by
   deleting again. Cases are the default Activity tab and stay scoped to the
   active Space, with active Cases listed first.

## Edge cases

- **No title yet or a manual Draft** — the Case stays draft as **Untitled case**;
  a manual Draft has no plans, summaries, or lifecycle until Start thread.
- **Start thread has no usable location** — it is unavailable or asks for a
  linked, online location in the Case's Project; it never starts elsewhere.
- **Prefilled notes** — the composer gets the saved notes unsent; editing or
  clearing it does not change the notes and nothing reaches the harness until send.
- **No plan or only cancelled items** — completion is **No plan**, never 0%;
  cancelled items leave the denominator.
- **Threshold never reached** — the Case stays draft with no mid-work summaries.
- **Configured adapter offline or model missing** — a hub warning names the
  failure; summaries pause until the target changes or a retry runs. Existing
  Cases stay readable.
- **Invalid summary JSON** — retry once with the validation error, then store the
  raw response as an invalid revision and summary error without pausing others.
- **Subthread changes or primary reopen** — a subthread archive, reopen, or
  delete changes only its card. Reopening a closed primary Case makes it active
  again; a draft returns to draft until it activates.
- **Close, attach, or delete conflicts** — a partial close or delete keeps the
  Case with an error and failed threads listed; retry or delete again. A
  duplicate returns the Case, a concurrent delete returns `409 case_busy`, a
  second attach `409 case_linked`, and a still-unlinked Case `409 case_unlinked`.
- **Case management disabled** — no manual creation, Start thread, new Cases,
  summaries, activation, or lifecycle transitions; existing Cases stay readable,
  and creating or starting reports that Case management is off.

## Out of scope

- Coupling Cases to orchestration, engine packages, or the pipeline DSL
- Attaching an arbitrary existing thread to a manual Draft after creation
- Backfilling Cases for threads created before the feature was enabled
- Manual status changes, manual summary editing, or cross-Space sharing
- Changing a Case's Space or Project after creation
- Sending user notes to the summarizer by default

## Technical appendix

<details>
<summary>Routes, data, and references</summary>
- Settings: `cases.enabled`, `cases.target` (`thread` or `fixed`), adapter,
  provider, and model when fixed, `cases.userTurnThreshold` (3),
  `cases.assistantMessageInterval` (10), and `cases.minSummaryIntervalMs` (120000).
- Hub API: list `GET /v1/cases?space=&status=&limit=`, read
  `GET /v1/cases/:caseID`, create `POST /v1/cases` with
  `{ title?, notes?, spaceID, projectID }`, notes `PATCH .../notes`, plans
  `POST .../plans/refresh` and `.../plans/request`, lifecycle `POST .../close`,
  `.../reopen`, `.../retry`, and `DELETE ...`. `retry` handles close, reopen, and
  summary; a delete step returns 400 `invalid_step`, so repeat the DELETE. A
  concurrent delete returns 409 `case_busy`. The list defaults to active.
- Manual start: `POST /v1/threads` accepts an optional `caseID`, creates the
  thread, and attaches it to that manual Draft, merging any auto-created Case.
  `409 cases_disabled` means Case management is off, `409 case_unlinked` means
  the Case has no primary thread, and `409 case_linked` means it has another.
- DTOs in `@clara/api-contract`: `ClaraCaseSummary`, `ClaraCaseDetail`,
  `ClaraCaseThread`, `ClaraCaseRevision`, `ClaraCaseStep`, and
  `ClaraCaseCreateBody`; `harnessID` and `threadID` are optional on a summary for
  a manual Draft. Revision kind is `intent`, `current`, or `outcome`; link role
  is `root`, `subthread`, or `related`. `ClaraThread.caseID` is the hub-owned
  link; `AgentInfo.casesEnabled` says whether the feature is on.
- Data: `clara_cases`, `clara_case_threads`, `clara_case_revisions`, and
  `clara_case_steps` in `clara.db`; `clara_cases.harness_id` and `thread_id` are
  nullable for a manual Draft, while `(harness_id, thread_id)` stays unique.
- Local device: the Cases status filter is `clara.casesStatusFilter` and defaults
  to `all`; the hub API still defaults an omitted `status` to active.
- Events: the hub watches harness thread create, rename, mode, archive, delete,
  and settle events; plan changes are read from the refreshed transcript.
- Summarizer: hidden thread in Plan mode, deny-all where supported, prompt guard
  otherwise; one prompt per revision, one validation retry, strict JSON schema,
  no harness tools, deleted or archived after use, and debounced by hash.
- Related: [Threads](threads/index.md), [Activity](threads/activity.md),
  [Panel controls](panel/controls.md), [Capabilities](capabilities.md).
</details>
