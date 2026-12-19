---
title: Running
description: See in-flight commands and tool calls linked to their Threads.
sidebar_position: 14
---

# Running

## Summary

**Running** is a full-window, read-only view of harness-reported tool calls that
are in flight. Shell commands are the default; a toggle reveals other tools.
Each row links back to the Thread that owns it. The sidebar button carries a
live count of confirmed shell commands across the pinned Spaces.

## User flow

1. Choose **Running** in the sidebar footer. The badge shows the number of shell
   commands that are running across the pinned Spaces and disappears at zero.
2. Read commands grouped by Space and Project, longest-running first. Each row
   shows the command, elapsed time, status, Thread title, and harness host.
3. Choose the Thread title to open the Thread in Chat.
4. Switch between **Pinned Spaces** and **This Space**. The page opens on pinned
   Spaces and does not change the open Space.
5. Choose **All tools** to include non-shell calls. **Commands** is the default.
6. Approvals that pause a call appear under **Waiting for you** instead of the
   running groups. They are excluded from the sidebar count.
7. Leave the page open for live updates, or choose **Refresh** to reconcile with
   the harnesses immediately.

## Core business rules

1. **Pinned Spaces are the default scope.** The open Space is included in that
   set even when it was not explicitly pinned. The page filters a single pinned
   query for **This Space**; it does not change the active Space.
2. **Only confirmed, in-flight shell commands count.** Starting and running
   commands from online harnesses count. Waiting approvals, other tools, and
   rows from an offline harness do not.
3. **Rows come from the harness, not the operating system.** A call exists while
   the harness reports it in flight. Finishing or failing removes it at once.
4. **Live events plus periodic snapshots.** The hub keeps one in-memory map from
   tool events and reconciles it with each harness's running threads and newest
   assistant messages. Snapshots run at most every ten seconds per harness;
   manual Refresh bypasses that interval. No command history is stored.
5. **Threads resolve through Clara identities.** Events carry harness thread
   IDs; the hub resolves them to public Thread IDs, titles, Spaces, and Projects
   before the browser sees them. Hidden automation Threads are excluded.
6. **Approvals are separate.** A pending permission pauses its known tool call.
   It appears in **Waiting for you**, not as active work, and resumes or
   disappears when the permission is answered.
7. **Offline means last known.** A call already seen stays visible when its
   harness disconnects, labelled **Last known running** and excluded from the
   count. A later snapshot removes it after the harness reconnects.
8. **No per-command control.** The view does not stop a single call or change a
   Thread; opening the Thread leads to the existing run controls.

## Edge cases

- **Nothing running** — the page explains the current scope. If only non-shell
  tools are active, it offers **Show all tools**.
- **No pinned Spaces** — the open Space is used; with no Spaces the page links
  to Chat and Space settings.
- **Harness offline or unreachable** — its rows remain marked last known and a
  footer names the offline harnesses. Other harnesses keep working.
- **Partial snapshot** — rows from successful running Threads appear; the page
  warns that some activity could not be refreshed while live events still apply.
- **Harness disconnects mid-call** — the last row stays visible and static
  rather than spinning as if confirmed live.
- **Background process outlives its tool call** — the call disappears when the
  harness reports it finished even if a detached process keeps running.
- **More than ninety-nine commands** — the badge shows `99+`; the page lists all
  rows returned.

## Out of scope

- Operating-system processes, process trees, CPU, memory, or disk metrics
- Per-command cancellation, signals, stdin, or terminal emulation
- Command history, finished-call timelines, exports, or retention
- Notifications or alerts for long-running commands

## Known gaps

- A call that starts and finishes between snapshots before the hub event stream
  was subscribed can be missed. Normal operation tracks events continuously.
- Snapshot reads the newest 20 assistant messages per running Thread. A running
  tool outside that window is not restored after a missed event.
- A command can spawn descendants that keep running after the reported call
  finishes; Clara cannot attribute those descendants to the Thread.
- Harnesses may report an in-flight call slightly after the process starts and
  slightly after it exits.
- Opening a Thread from a row lands at its newest output; it does not scroll to
  or highlight the specific tool card.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route: `/running`; sidebar item in `sidebar-nav.ts`; page
  `apps/web/src/pages/running-page.tsx`.
- Endpoint: `GET /v1/activity/running-tools?spaces=id1,id2&refresh=`.
  Response: `ClaraRunningToolsResponse` in `@clara/api-contract`.
- Hub service: `apps/hub/server/src/activity/running.ts`, instantiated by the
  runtime controller and subscribed to `HarnessEventHub`.
- Parent-session events: `thread.tool.*`, `thread.shell.*`, `thread.idle`,
  `thread.execution.*`, `permission.asked/replied`.
- Snapshot reads: adapter `/threads/active`, `/threads/:id`,
  `/threads/:id/messages?type=assistant&order=desc&limit=20`, and `/permissions`.
- Web helpers and hook: `src/features/running/running-tools.ts` and
  `use-running-tools.ts`; rows under `src/components/running/`.
- Query key: `queryKeys.runningTools(spaceIDs)`; live invalidation in the SDK's
  `query-invalidation.ts`.
- Related: [Activity](threads/activity.md), [Thread panel](thread-panel.md),
  [chat](chat/index.md), [harnesses](harness-adapters.md).

</details>
