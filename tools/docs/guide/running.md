---
title: Running commands
description: See which commands and tools are running and jump back to their Threads.
sidebar_position: 5.2
---

# Running commands

When a machine gets busy, **Running** shows which harness-reported commands and
tool calls are still in flight, and which Thread is running each one.

Choose **Running** in the sidebar footer. Its badge shows the number of shell
commands currently running across your pinned Spaces. The badge stays current
while you are elsewhere in Clara and disappears when nothing is running.

## Read the list

Commands are grouped by Space and Project, with the longest-running calls first.
Each row shows:

- The command, or the tool name and a short summary for other tools
- How long it has been running and whether it is starting or running
- The Thread that owns it — choose the title to open that Thread
- The harness and machine running it

Approvals pause a call. Those calls appear under **Waiting for you** and are not
counted as running commands.

## Choose the scope and detail

The page opens on **Pinned Spaces** — the Spaces kept in your sidebar, including
the one you have open. Choose **This Space** to see only the open Space.

**Commands** is selected by default. Choose **All tools** to include file edits,
searches, and other tool calls. Use **Refresh** to reconcile with the harnesses
immediately.

## What Clara can see

Running shows tool calls the harness reports, not every process on the machine.
A command that starts a detached server can disappear from the list when the
tool call itself finishes while the server keeps running. Clara also cannot stop
one command from this page; open its Thread to use the run controls.

If a harness goes offline, its last rows stay visible and are marked **Last
known running** until it reconnects and Clara can check again.
