---
title: Running commands
description: See which commands and tools are running on local and remote machines and jump back to their Threads.
sidebar_position: 5.2
---

# Running commands

When a machine gets busy, **Running** shows which harness-reported commands and
tool calls are still in flight, and which Thread is running each one.

Choose **Running** in the sidebar footer. Its badge counts shell commands
confirmed running on the local machine within your pinned Spaces. It stays
current while you are elsewhere in Clara and disappears when the count is zero.
Remote machines, other tools, waiting approvals, and unconfirmed rows are not
counted; if Clara cannot identify the local machine, the badge stays at zero.

## Choose Local or Remote

The page stays scoped to your pinned Spaces — the Spaces kept in the sidebar,
including the one you have open — and never changes the open Space. Use
**Local** and **Remote** (Local is the default) to choose which machines to
show.

- **Local** is the computer running Clara Desktop. In a browser, Local is
  available only when Clara is open on the hub's own machine through its local
  connection; from any other browser or device, Local is unavailable and you
  use Remote.
- **Remote** lists the other machines, grouped by device. When the hub's machine
  is not your local machine, its group comes first and the other remote
  machines follow. Each row shows its Space and Project inline so you can tell
  where the work belongs.

Each device section uses the same host card as **Hosts** in the hub panel:
machine name, connection type, CPU, memory, and disk bars, or **Error** when an
online adapter has not reported a sample yet. Devices with no online adapter
are not shown.

## Read the list

Rows are sorted longest-running first on each device. Each row shows:

- The command, or the tool name and a short summary for other tools
- How long it has been running and whether it is starting or running
- The Thread that owns it — choose the title to open that Thread
- The harness running it

Approvals pause a call. Those calls appear under **Waiting for you** instead of
the running list, follow the Local or Remote scope you selected (on Remote each
one names its device), and are not counted as running commands.

**Commands** is selected by default. Choose **All tools** to include file edits,
searches, and other tool calls. Use **Refresh** to reconcile with the harnesses
immediately.

## What Clara can see

Running shows tool calls the harness reports, not every process on the machine.
A command that starts a detached server can disappear from the list when the
tool call itself finishes while the server keeps running. Clara also cannot stop
one command from this page; open its Thread to use the run controls.

Rows from an offline harness are not shown. If a harness is online but Clara
cannot refresh it, its existing rows stay visible as last known and the page
says the data may be incomplete; live updates still apply until it recovers.
