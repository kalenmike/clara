---
title: Running
description: See in-flight commands, tool calls, and running Threads across local and remote machines.
sidebar_position: 14
---

# Running

## Summary

**Running** is a full-window, read-only view of harness-reported tool calls and
Threads that are in flight across the pinned Spaces. Machine scope is **Local**,
**Remote**, or **All**; view is **Commands**, **All tools**, or **Threads**.
Each row links to its Thread, and the sidebar icon turns green and pulses while
confirmed shell commands run on the local machine.

## User flow

1. Choose **Running** in the sidebar footer. Its icon turns green and pulses while
   confirmed local shell commands run in the pinned Spaces (no pulse with reduced motion); tooltip and label give the count.
2. The page opens on **Local + Commands**. Machine scope and view combine, stay scoped to the pinned Spaces, and never change the open Space. Closing returns to the Thread or Space view Running was opened from, or to the session's remembered thread when opened directly.
3. Devices use host cards like **Devices** in the hub panel. In All, local and
   remote devices share one list, with the local machine identified and first.
   The hub machine leads the remote devices.
4. Tool rows show the command or tool, elapsed time, status, Thread title, and
   harness. Thread rows show title, status, device, Space and Project, and last
   update. Choose a Thread title to open it in Chat.
5. Any running subagent carries a **Subagent** chip, even when its parent is not
   running. Forks have a parent ID but are not subagents and stay unlabelled.
6. Background work carries a **Background** chip, even after its Thread idles.
7. Paused approvals appear under **Waiting for you** in Commands and All tools,
   filtered to machine scope and naming the device when more than one is shown.
   They never appear in Threads and never light the sidebar icon.
8. Live events keep the page current; **Refresh** reconciles with harnesses now.

## Core business rules

1. **Pinned Spaces are the only scope.** The view covers sidebar Spaces plus the
   open Space. Machine scope never filters to one Space or changes the open Space.
2. **Local, Remote, and All.** Local is the desktop machine matched by OS
   hostname, or the hub host over a browser loopback connection. Other browsers
   see Local unavailable but can use Remote or All. In All, local unavailability
   does not hide remote devices; only Local blocks the list. Empty states name
   the selected scope and view.
3. **Only confirmed shell commands count.** The sidebar icon reflects confirmed
   local shell commands in the pinned Spaces, excluding remote devices, other
   tools, waiting approvals, and unconfirmed rows. It stays normal without local
   identity and ignores the page filters.
4. **Rows come from harness reports.** A tool call exists while a harness
   reports it in flight. A running Thread exists while the harness reports it
   active and not blocked on pending input or approval. Idle, finished, waiting,
   and hidden automation Threads are omitted. In-memory maps reconcile with
   active threads and the newest assistant messages every ten seconds; Refresh
   bypasses the interval. No history is stored.
5. **Background work outlives its turn.** Only its end event, Thread deletion,
   going offline, or a snapshot without it removes the row.
6. **Threads do not depend on tool calls.** A thinking or streaming Thread
   appears without a running tool. Running subagents are Clara Threads with a
   parent relationship and appear without their parent. A harness that does not
   report a child run as a Thread cannot contribute a row for it.
7. **Offline rows disappear; uncertain online rows stay last known.** Offline
   harnesses contribute no rows. An online harness whose snapshot fails keeps
   last-known rows, warns that data may be incomplete, and never contributes to
   the sidebar icon.
8. **Approvals pause a call and its Thread.** A pending permission puts the call
   under **Waiting for you** in Commands and All tools and removes its Thread
   from Threads. Answering lets the next snapshot or event restore running work.

## Edge cases

- **Nothing running** — copy names the selected scope and view. With only
  non-shell tools active in Commands, the page offers **Show all tools**.
- **No pinned Spaces** — a missing open Space links to Chat and Space settings.
- **Local unavailable** — Local is blocked; Remote and All still show available
  devices. The sidebar icon stays in its normal state.
- **All with local unavailable** — remote devices remain visible with a notice.
- **Harness offline** — its rows disappear and devices with no online adapter
  are omitted.
- **Snapshot fails** — last-known rows stay visible with a warning; live events
  still apply.
- **Missing resource sample** — an online adapter without a sample shows
  **Error** on its device card.
- **Detached process or parent idle** — a finished tool disappears even if its
  process continues; a running subagent still appears when its parent is idle.
- **Older hub without Thread snapshots** — Threads reports that activity is
  unavailable instead of claiming nothing is running.

## Out of scope

- OS process control, process trees, or inspection beyond host resource samples
- Per-command cancellation, signals, stdin, or terminal emulation
- Command or Thread history, finished timelines, exports, or retention
- Notifications for long-running work
- Waiting-for-input Threads in the Threads view

## Known gaps

- Calls that start and finish between snapshots before event subscription can be
  missed.
- Snapshots read the newest 20 assistant messages per running Thread; older
  running tools are not restored after a missed event.
- Descendants can outlive a reported command and cannot be attributed to it.
- Subagents appear only when the harness reports them as Threads.
- Harnesses may report work slightly after start and slightly after stop.
- Opening a row lands at newest output, not the specific tool card.
- Local matching uses hostname hints; renames or duplicate names can group
  devices incorrectly.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route `/running`; page `apps/web/src/pages/running-page.tsx`; sidebar icon
  state in `sidebar.tsx`, pulse in `index.css`.
- `GET /v1/activity/running-tools?spaces=id1,id2&refresh=` returns
  `ClaraRunningToolsResponse`: `data[]` running tools, optional `threads[]`
  (`{ harnessID, thread }`, omitted by older hubs) for actively running,
  non-waiting Threads, `harnesses[]` with `hostInfo`, optional `resources`, and
  legacy `host`, plus optional `hubMachine.hostname`. Offline harnesses stay in
  the list but contribute no rows.
- `HostMetricsCache` in `host-metrics.ts` serves host samples with five-second
  success TTL, thirty-second failure retention, request dedupe, and offline
  drop.
- Local identity: desktop `local_hostname` in `apps/desktop/src-tauri/src/lib.rs`;
  web `desktopHostname()` caches per session and does not cache failures. Browser
  Local requires loopback and uses `hubMachine`.
- Device cards use `HostResourceDevice` in
  `packages/ui/src/patterns/host-resources.tsx`; see [Devices](panel/access.md).
- Hub service `apps/hub/server/src/activity/running.ts` subscribes to
  `HarnessEventHub`, tracks running Thread IDs from `/threads/active`, and
  removes waiting Threads on pending permissions, forms, or terminal lifecycle
  events.
- Events: `thread.tool.*`, `thread.shell.*`, `thread.background.*`,
  `thread.idle`, `thread.execution.*`, `permission.asked/replied`, and
  `form.created/replied/cancelled`.
- Snapshot reads: `/threads/active`, `/threads/:id`,
  `/threads/:id/messages?type=assistant&order=desc&limit=20`, `/permissions`,
  and `/threads/background` with the `background` capability.
- Web helpers: `src/features/running/running-tools.ts`,
  `use-running-tools.ts`, and rows in `src/components/running/`. Subagent
  classification uses `isSubagentThread` so forks stay unlabelled.
- Query key `queryKeys.runningTools(spaceIDs)`; invalidation in the SDK's
  `query-invalidation.ts`.
- Related: [Cases](cases.md), [Activity endpoint](threads/activity.md),
  [Thread panel](thread-panel.md), [chat](chat/index.md),
  [harnesses](harness-adapters.md).

</details>
