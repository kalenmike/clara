---
title: Activity
description: Read the Cases and Threads views for the active Space.
sidebar_position: 4
---

# Activity

## Summary

The Activity page carries two views for the active Space. **Cases** is always
the default view and lists the hub-owned Case summaries, including manual drafts
with no thread yet; when Case management is disabled it reports that creation and
Start thread are unavailable. **Threads** is the raw read-only Inbox and Outbox
overview across every Project, Location, and paired harness. Both views read
across Projects; only a Case page changes Case state.

## User flow

1. Choose **Activity** from the icon links at the bottom of the sidebar. The page
   follows the Space opened last, or the first Space when none has been used, and
   opens full-window without the Space sidebar; the header's close button
   returns to chat. Activity opens on **Cases**; **Threads** is beside it.
2. In **Cases**, read the status-filtered list for the active Space. It starts
   with every status and remembers the selected combination on this device.
   Choose **New case** to create a draft for the active Space with a Project,
   title, and notes, then open a Case or its primary thread. There is no Space
   menu here.
3. Choose **Threads** and read the summary for active threads, Inbox and Outbox
   counts, harnesses, tokens, and reported spend.
4. Read each harness section. Only harnesses with a Location in the active
   Space's Projects appear, in pairing order, with threads oldest first.
5. Read a thread card for its Inbox or Outbox badge, Space, Project, harness,
   agent, model, last update, token total, and reported spend.
6. Read the plan checklist in the card; the header shows completed items against
   the total.
7. Choose a thread title to open it, on any harness in the Space.
8. Leave the page open for a refresh every ten seconds, or press **Refresh** to
   reload immediately and bypass the activity caches. Read the Other harnesses
   row for Space harnesses with no Inbox or Outbox threads, or ones that are
   offline or could not be checked.

## Core business rules

1. Only threads whose Clara Space is the active Space appear. Threads in other
   Spaces, and harnesses without a Location in the active Space's Projects, are
   not read.
2. A thread appears while it is in the Inbox or Outbox on any harness in the
   Space. Archived and snoozed threads are hidden, and drafts are not part of
   either mailbox. [Threads](index.md) defines both mailboxes once.
3. Cards keep their position. Threads are ordered by creation time within each
   harness, and harness sections follow pairing time. A run finishing changes
   the card's badge instead of moving it; new threads append to their harness.
4. Thread totals and spend come from the thread record the harness returns.
   Spend is the amount the harness reports, not a price estimate.
5. The plan is the newest completed `todowrite` call in the newest assistant
   messages. When that page has no plan and older messages exist, the hub reads
   the thread context the same way the thread panel does. An empty list means
   the agent cleared the plan.
6. **Cases is always the default Activity view.** It lists the hub-owned Cases
   for the active Space, starts with every status and Active first, and can show
   any combination of Active, Draft, and Closed. A manual draft has a Project,
   title, and notes but no harness, thread, plan, or lifecycle until the Case
   starts its thread. When Case management is disabled, creation and Start thread
   report that it is off. The **Threads** tab is read-only: it cannot start,
   steer, interrupt, or delete a thread. Closing, reopening, and deleting belong
   to a Case page.
7. A Space harness that is offline or fails its lookup is reported on the page
   without hiding results from other Space harnesses. A thread whose transcript
   cannot be read is still shown and marked as a partial harness failure.
8. **Headless threads never appear.** The hub marks its hidden summary threads
   locally on every adapter and creates them in Plan mode with deny-all
   permissions; Plan and deny-all are enforced where supported, and the prompt
   guard is the fallback. They stay out of both tabs, panel threads, push, and
   Case tracking.

## Edge cases

- **Nothing to show yet** — the page explains the missing step: open a Space from
  Chat, add a Project with a Location on a paired harness, or pair a harness.
- **No Cases** — the Cases view offers New case and explains that a primary
  thread also creates one. When Case management is off, creation and Start thread
  report that it is disabled. Existing Cases stay readable; new ones wait until
  it is on.
- **No Inbox or Outbox threads** — the page explains when threads appear and
  that snoozed and archived threads stay hidden.
- **Space harness offline** — its threads cannot be read, so it appears as
  offline.
- **Partial harness failure** — loaded threads still appear; the harness is
  marked Partial with a count of threads that could not be classified.
- **Transcript unavailable** — the thread still appears, and its plan says
  Plan unavailable.
- **No plan** — the card says No plan yet; outside the plan budget it says Plan
  not loaded.
- **Snooze or archive on any Space harness** — the query refreshes shortly after
  the thread event, so the card disappears before the next poll.
- **Refresh fails** — the page keeps the last successful result.

## Out of scope

- Starting, steering, interrupting, or deleting threads from the Threads view;
  Case actions live on a Case page
- Switching the active Space or choosing a default harness here
- Showing drafts, snoozed threads, or archived threads
- Estimated or historical spend, usage charts, file activity, or a waterfall
  timeline

## Known gaps

- The hub reads up to 1,000 non-archived threads per Space harness; older
  Inbox or Outbox threads beyond that bound are not shown.
- Plans load for Outbox threads first and then the 50 most recently updated
  threads per harness; older cards show Plan not loaded. A plan older than the
  context the harness keeps, such as one dropped by compaction, is not shown.
- Running plans can be up to five seconds stale and idle plans up to five
  minutes stale during polling. **Refresh** bypasses both caches.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: `/activity` redirects to `/activity/cases`; the raw thread view is
  `/activity/threads`.
- Endpoint: `GET /v1/activity/threads?space=<claraspace>`; omitting `space`
  keeps the legacy unscoped fan-out for older clients. The deprecated alias
  `GET /v1/activity/running?space=` returns only running threads.
- Panel monitor: the hub panel's read-only **Threads** view calls
  `GET /v1/threads/monitor?harnessID=&running=&archived=&q=&limit=` (limit
  1–500) and receives per-harness status plus thread rows; it is separate from
  the Space-scoped Activity endpoint, and `clara threads` prints the same
  snapshot.
- Cases: `GET /v1/cases?space=&status=&limit=` lists Cases and
  `GET /v1/cases/:caseID` reads one; the Cases tab and its detail page render
  those DTOs. See [cases.md](../cases.md).
- Response: `ClaraActivityThreadsResponse` in `@clara/api-contract`.
- Mailbox rules: `resolveThreadMailbox` in `@clara/shared-types`.
- Page: `apps/web/src/pages/activity-page.tsx`; cards under
  `apps/web/src/components/activity/`; hook `use-activity-threads.ts`.
- Hub fan-out: `apps/hub/server/src/activity/threads.ts`; plan parsing
  `findPlanTodos` in `@clara/api-contract`.
- The hub resolves the Space's Projects and Locations, asks only those harnesses
  for active threads, pending permissions, and every page of non-archived
  threads, overlays Clara metadata, then keeps the requested Space. Mailbox
  signals come inline from the hub's persisted thread summary; plans are cached
  per harness and thread and `?refresh=true` bypasses the plan cache.
- Related: [threads](index.md), [thread panel](../thread-panel.md),
  [chat](../chat/index.md).

</details>
