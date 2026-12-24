---
title: Running commands and threads
description: See which commands, tools, and threads are running on local and remote machines and jump back to their Threads.
sidebar_position: 5.2
---

# Running commands and threads

When a machine gets busy, **Running** shows which harness-reported commands,
tool calls, and threads are still in flight, and which Thread owns each one.

Choose **Running** in the sidebar footer. Its icon turns green and pulses
gently while shell commands are confirmed running on the local machine within
your pinned Spaces. It stays current while you are elsewhere in Clara and
returns to normal when nothing is running. Hover over it to see the count.
Closing Running returns you to the Thread or view you opened it from. Remote
machines, other tools, waiting approvals, and unconfirmed rows are not counted;
if Clara cannot identify the local machine, the icon stays in its normal state.

## Choose Local, Remote, or All

The page stays scoped to your pinned Spaces — the Spaces kept in the sidebar,
including the one you have open — and never changes the open Space. Use
**Local**, **Remote**, and **All** (Local is the default) to choose which
machines to show.

- **Local** is the computer running Clara Desktop. In a browser, Local is
  available only when Clara is open on the hub's own machine through its local
  connection; from any other browser or device, Local is unavailable and you
  use Remote or All.
- **Remote** lists the other machines, grouped by device. When the hub's machine
  is not your local machine, its group comes first and the other remote
  machines follow.
- **All** combines local and remote devices in one list. If the local machine is
  unavailable, remote devices still appear with a notice.

Each row shows its Space and Project inline so you can tell where the work
belongs. Each device section uses the same host card as **Devices** in the hub
panel: machine name, connection type, CPU, memory, and disk bars, or **Error**
when an online adapter has not reported a sample yet. Devices with no online
adapter are not shown.

## Choose Commands, All tools, or Threads

**Commands** is selected by default. Choose **All tools** to include file edits,
searches, and other tool calls. Choose **Threads** to see each actively running
Thread once instead of each tool call. The view and machine choices combine.

In Commands and All tools, rows are sorted longest-running first on each device.
Each row shows:

- The command, or the tool name and a short summary for other tools
- How long it has been running and whether it is starting or running
- The Thread that owns it — choose the title to open that Thread
- The harness running it, and a **Subagent** chip when the call belongs to a
  subagent
- A **Background** chip when the agent started the work in the background and
  moved on, such as a dev server or a subagent left running

Approvals pause a call. Those calls appear under **Waiting for you** instead of
the running list, follow the selected machine scope (when more than one device
is shown, each one names its device), and are not counted as running.

Threads lists root threads and subagents that are actively running. A subagent
has a **Subagent** chip and appears even when its parent Thread is not running.
Threads waiting for input or approval are excluded because they are paused;
idle and finished Threads are excluded too. Use the tool views to find calls
that are waiting for you. Use **Refresh** to reconcile with the harnesses
immediately.

## What Clara can see

Running shows tool calls and threads the harness reports, not every process on
the machine. Work the agent runs in the background stays listed with a
**Background** chip until it ends, even after its Thread goes idle; Claude Code
reports its background commands and subagents this way. A command that detaches
a server on its own can still disappear from the list when the tool call itself
finishes while the server keeps running. A subagent appears as a Thread only when
its harness reports it as a Clara Thread. Clara also cannot
stop one command from this page; open its Thread to use the run controls.

Rows from an offline harness are not shown. If a harness is online but Clara
cannot refresh it, its existing rows stay visible as last known and the page
says the data may be incomplete; live updates still apply until it recovers.
