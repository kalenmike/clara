---
title: Running
description: See in-flight commands and tool calls across local and remote machines.
sidebar_position: 14
---

# Running

## Summary

**Running** is a full-window, read-only view of harness-reported tool calls that
are in flight across the pinned Spaces, split into **Local** and **Remote**
machines. Each row links back to the Thread that owns it, and the sidebar
button carries a live count of confirmed shell commands on the local machine.

## User flow

1. Choose **Running** in the sidebar footer. The badge counts confirmed shell
   commands on the local machine within the pinned Spaces and disappears at
   zero.
2. The page opens on **Local** when the local machine is known. Choose
   **Remote** to see other machines. Both views stay scoped to the pinned Spaces
   and do not change the open Space.
3. On **Remote**, each device has a card with CPU, memory, and disk bars like
   **Hosts** in the hub panel. The hub machine's group appears first when it is
   not the local machine, and the other remote machines follow. Rows show their
   Space and Project inline.
4. Rows show the command or tool, elapsed time, status, Thread title, and
   harness. Choose the Thread title to open the Thread in Chat.
5. Choose **Commands** (default) or **All tools** to include non-shell calls.
6. Approvals that pause a call appear under **Waiting for you**, filtered to the
   active Local or Remote scope; on Remote each approval names its device. They
   are excluded from the sidebar count.
7. Leave the page open for live updates, or choose **Refresh** to reconcile with
   the harnesses immediately.

## Core business rules

1. **Pinned Spaces are the only scope.** The view covers the Spaces kept in the
   sidebar plus the open Space. Local / Remote selects the device scope and
   never filters to one Space or changes the open Space.
2. **Local is this machine; Remote is the others.** In the desktop app, Local
   is the computer running the app, matched by its OS hostname. In a browser,
   Local works only while Clara is open on the hub host over the loopback local
   connection; other browsers see Local as unavailable and use Remote. Hostname
   matching is deliberate, and a browser does not read the visitor's hostname.
   Remote groups other devices, and the hub machine group appears first whenever
   it is not local.
3. **Only confirmed shell commands count.** The sidebar badge counts confirmed
   running shell commands on the local machine within the pinned Spaces. It
   excludes remote devices, non-shell tools, waiting approvals, and rows from a
   harness whose snapshot is not confirmed, and it is zero when local identity
   is unavailable.
4. **Rows come from the harness, not the operating system.** A call exists while
   an online harness reports it in flight; finishing or failing removes it at
   once. Live events feed one in-memory map, reconciled with each harness's
   active threads and newest assistant messages at most every ten seconds;
   manual Refresh bypasses that interval and no history is stored. The hub
   resolves harness thread IDs to public Thread IDs, Spaces, and Projects and
   excludes hidden automation Threads.
5. **Offline rows disappear; uncertain online rows stay last known.** Offline
   harnesses contribute no rows and no footer sentence lists them. An online
   harness whose snapshot fails keeps its existing rows marked last known,
   warns that the data may be incomplete, and never contributes to the badge.
6. **Approvals are separate and device-scoped.** A pending permission pauses its
   known tool call. It appears under **Waiting for you** only for the active
   Local or Remote scope, resumes or disappears when answered, and is never
   counted as running.

## Edge cases

- **Nothing running** — the page explains the current scope. If only non-shell
  tools are active, it offers **Show all tools**.
- **No pinned Spaces** — the open Space is used; with no Spaces the page links
  to Chat and Space settings.
- **Browser away from the hub host** — Local is unavailable and Remote is used,
  including for approvals; the sidebar badge stays at zero.
- **Local identity unavailable** — a failed desktop hostname lookup leaves no
  local identity, so the badge stays at zero.
- **Harness offline** — its rows disappear and no offline-harness footer is
  shown; a device with no online adapter is omitted from Running.
- **Online harness snapshot fails** — its last-known rows stay visible, the page
  warns that some activity could not be refreshed, and live events still apply.
- **Device resource sample missing** — a device card shows **Error** while an
  adapter is online but has not reported a sample.
- **Background process outlives its tool call** — the call disappears when the
  harness reports it finished even if a detached process keeps running.
- **More than ninety-nine commands** — the badge shows `99+`; the page lists all
  rows returned.

## Out of scope

- Operating-system process control, process trees, or inspection beyond the
  adapter-reported host resource sample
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
- Local matching uses reported hostnames, which are display hints rather than
  hardware identity; a renamed or duplicate hostname can group machines
  incorrectly.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route: `/running`; sidebar item in `sidebar-nav.ts`; page
  `apps/web/src/pages/running-page.tsx`; badge in `sidebar.tsx`.
- Endpoint: `GET /v1/activity/running-tools?spaces=id1,id2&refresh=`;
  response `ClaraRunningToolsResponse` in `@clara/api-contract`.
- Response fields: `harnesses[]` carries structured `hostInfo`
  (`ClaraHarnessHost`), optional `resources` (`ClaraHostResourceMetrics`), and
  the legacy `host` summary; top-level `hubMachine` carries an optional
  `hostname`. Offline harnesses stay in the list but contribute no tool rows.
- Shared host samples: `HostMetricsCache` in `host-metrics.ts` serves the panel
  and Running (five-second success TTL, thirty-second failure retention,
  concurrent-request dedupe, offline drop, unsupported until reconnect).
- Local identity: desktop `local_hostname` Tauri command in
  `apps/desktop/src-tauri/src/lib.rs`; web `desktopHostname()` in
  `apps/web/src/lib/desktop-runtime.ts` caches per session and keeps failures
  uncached. Browser Local requires the loopback connection and uses `hubMachine`.
- Device cards: `HostResourceDevice` in
  `packages/ui/src/patterns/host-resources.tsx`; panel [Hosts](panel/access.md).
- Hub service: `apps/hub/server/src/activity/running.ts`, subscribed to
  `HarnessEventHub`.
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
