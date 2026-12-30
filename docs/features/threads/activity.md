---
title: Activity
description: The Activity surface now opens Cases; the raw thread activity endpoint remains for API consumers.
sidebar_position: 4
---

# Activity

## Summary

The Activity surface for the active Space is now the **Cases** page. Choose
**Cases** from the icon links at the bottom of the sidebar; it opens full-window
without the Space sidebar, and the header's close button returns to the chat
route it was opened from or the session's remembered thread. See
[cases.md](../cases.md) for the Cases list, Case detail, and Case editing
behavior.

The former raw **Threads** view is no longer reachable in the web client. The
**Threads** tab and its page, components, and hook are removed;
`/activity/threads` redirects to `/activity/cases`. The hub endpoint
`GET /v1/activity/threads` and the SDK client remain unchanged for API
consumers.

## User flow

1. Choose **Cases** at the bottom of the sidebar. The page opens full-window for
   the active Space without the Space sidebar; the header's close button returns
   to the chat route it was opened from or the session's remembered thread.
2. Read the open Cases list or switch to **Archived**. Choose **New case** to
   create an empty Case, or open a Case card to view its threads and logs.
3. Use the top-right ellipsis menu on a Case to edit details, archive or
   restore, or delete it. Archived Cases stay read-only; archive and delete
   always confirm first.
4. Use the icon-only Refresh control on the Cases list or Case detail to reload
   immediately; the icon spins while the request runs.
5. API consumers can still call the Space-scoped thread activity endpoint with
   `?refresh=true` to bypass the plan cache; there is no corresponding web
   screen.

## Core business rules

1. **Cases is the only Activity view.** It lists open Cases for the active
   Space, most recently updated first, with an Archived view. Creating, linking,
   archiving, restoring, and deleting Cases are explicit actions. A Case can be
   empty, a thread can belong to several Cases, and archiving or deleting a Case
   never changes threads. Archived Cases are read-only.
2. **The thread activity endpoint stays Space-scoped.** Only threads whose Clara
   Space is the active Space appear. Threads in other Spaces, and harnesses
   without a Location in the active Space's Projects, are not read.
3. **The endpoint reports Inbox and Outbox threads.** A thread appears while it
   is in the Inbox or Outbox on any harness in the Space. Archived and snoozed
   threads are hidden, and drafts are not part of either mailbox.
   [Threads](index.md) defines both mailboxes once.
4. **Thread order is stable.** Threads are ordered by creation time within each
   harness, and harness sections follow pairing time. New threads append to
   their harness.
5. **Thread totals and spend come from the harness record.** The endpoint
   reports the thread record the harness returns. Spend is the amount the
   harness reports, not a price estimate.
6. **Plans follow the thread record.** The plan is the newest completed to-do
   call in the newest assistant messages; when that page has no plan and older
   messages exist, the hub reads the thread context the same way the thread
   panel does. An empty list means the agent cleared the plan.
7. **Automation threads never appear.** Threads marked by the hub as automation
   stay out of the activity endpoint, panel push, and Case linking.
8. **Reads are read-only.** The thread activity endpoint cannot start, steer,
   interrupt, or delete a thread.

## Edge cases

- **No Cases** — the Cases page offers New case and explains that Cases are
  created by hand; thread activity never creates one.
- **Space harness offline** — its threads cannot be read, so the harness is
  reported as offline.
- **Partial harness failure** — loaded threads still appear; the harness is
  marked Partial with a count of threads that could not be classified.
- **Transcript unavailable** — the thread is still returned and its plan says
  Plan unavailable.
- **No plan** — the thread reports no plan; outside the plan budget it says Plan
  not loaded.
- **Refresh** — the thread activity endpoint accepts `?refresh=true` to bypass
  the plan cache.

## Out of scope

- A live raw Threads screen in the web client
- Starting, steering, interrupting, or deleting threads through the activity
  endpoint; Case actions live on a Case page and never change threads
- Showing drafts, snoozed threads, or archived threads
- Estimated or historical spend, usage charts, file activity, or a waterfall
  timeline

## Known gaps

- The hub reads up to 1,000 non-archived threads per Space harness; older
  Inbox or Outbox threads beyond that bound are not shown.
- Plans load for Outbox threads first and then the 50 most recently updated
  threads per harness; older threads show Plan not loaded. A plan older than the
  context the harness keeps, such as one dropped by compaction, is not shown.
- Running plans can be up to five seconds stale and idle plans up to five
  minutes stale while cached. `?refresh=true` bypasses both caches.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Web routes: `/activity` and `/activity/threads` redirect to
  `/activity/cases`; `/activity/cases` renders the Cases list and
  `/activity/cases/:caseID` renders a Case. See [cases.md](../cases.md).
- Endpoint: `GET /v1/activity/threads?space=<claraspace>`; omitting `space`
  keeps the legacy unscoped fan-out for older clients. The deprecated alias
  `GET /v1/activity/running?space=` returns only running threads.
- Panel monitor: the hub panel's read-only **Threads** view calls
  `GET /v1/threads/monitor?harnessID=&running=&archived=&q=&limit=` (limit
  1–500) and receives per-harness status plus thread rows; it is separate from
  the Space-scoped Activity endpoint, and `clara threads` prints the same
  snapshot.
- Cases: `GET /v1/cases?space=&view=open|archived&limit=` lists Cases and
  `GET /v1/cases/:caseID` reads one; the Cases list and detail page render those
  DTOs. See [cases.md](../cases.md).
- Response: `ClaraActivityThreadsResponse` in `@clara/api-contract`.
- Mailbox rules: `resolveThreadMailbox` in `@clara/shared-types`.
- Hub fan-out: `apps/hub/server/src/activity/threads.ts`; plan parsing
  `findPlanTodos` in `@clara/api-contract`.
- The hub resolves the Space's Projects and Locations, asks only those harnesses
  for active threads, pending permissions, and every page of non-archived
  threads, overlays Clara metadata, then keeps the requested Space. Mailbox
  signals come inline from the hub's persisted thread summary; plans are cached
  per harness and thread and `?refresh=true` bypasses the plan cache.
- Related: [threads](index.md), [Cases](../cases.md),
  [thread panel](../thread-panel.md), [chat](../chat/index.md).

</details>
