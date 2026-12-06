---
title: Activity
description: Read the cross-Project Inbox and Outbox view for the active Space.
sidebar_position: 4
---

# Activity

## Summary

The Activity page shows the active Space's Inbox and Outbox threads across
every Project, its Locations, and paired harness. It is a read-only overview for
people who run agents in more than one Project or on more than one machine and
want to see waiting work and work in progress in one place.

## User flow

1. Choose **Activity** from the icon links at the bottom of the sidebar. The page
   follows the Space opened last, or the first Space when none has been used, and
   opens full-window without the Space sidebar; the header's close button
   returns to chat.
2. Read the summary for active threads, Inbox and Outbox counts, harnesses,
   tokens, and reported spend.
3. Read each harness section. Only harnesses with a Location in the active
   Space's Projects appear, in pairing order, with threads oldest first.
4. Read a thread card for its Inbox or Outbox badge, Space, Project, harness,
   agent, model, last update, token total, and reported spend.
5. Read the plan checklist in the card; the header shows completed items against
   the total.
6. Choose a thread title to open it, on any harness in the Space.
7. Leave the page open for a refresh every ten seconds, or press **Refresh** to
   reload immediately and bypass the activity caches.
8. Read the Other harnesses row for Space harnesses with no Inbox or Outbox
   threads, or ones that are offline or could not be checked.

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
6. The page is read-only. It cannot start, steer, interrupt, or delete a
   thread, and it cannot switch the active Space.
7. A Space harness that is offline or fails its lookup is reported on the page
   without hiding results from other Space harnesses. A thread whose mailbox
   signals fail is still shown and marked as a partial harness failure.

## Edge cases

- **No Space selected** — the page explains that a Space must be opened from Chat
  first.
- **Space without Projects** — the page explains that the Space needs a Project
  with a Location on a paired harness.
- **No harnesses available** — the page explains that a harness must be paired
  and added to the Space.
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

- Starting, steering, interrupting, or deleting threads from this page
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

- Endpoint: `GET /v1/activity/threads?space=<claraspace>`; omitting `space`
  keeps the legacy unscoped fan-out for older clients. The deprecated alias
  `GET /v1/activity/running?space=` returns only running threads.
- Response: `ClaraActivityThreadsResponse` in `@clara/api-contract`.
- Mailbox rules: `resolveThreadMailbox` in `@clara/shared-types`.
- Page: `apps/web/src/pages/activity-page.tsx`; cards under
  `apps/web/src/components/activity/`; hook `use-activity-threads.ts`.
- Hub fan-out: `apps/hub/server/src/activity/threads.ts`; plan parsing
  `findPlanTodos` in `@clara/api-contract`.
- The hub resolves the Space's Projects and Locations, asks only those harnesses
  for active threads, pending permissions, and every page of non-archived
  threads, overlays Clara metadata, then keeps the requested Space. Plans and
  signals are cached per harness and thread; `?refresh=true` bypasses both.
- Related: [threads](index.md), [thread panel](../thread-panel.md),
  [chat](../chat/index.md).

</details>
