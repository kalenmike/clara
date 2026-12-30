---
title: Understand the screen
description: The vocabulary Clara uses for hubs, Spaces, Projects, threads, and agents.
sidebar_position: 2
---

# Understand the screen

Clara borrows a few words from the harness it connects to and adds a few of its
own. These are the ones you will see most often.

## The moving parts

| Term            | What it means                                                                                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hub**         | The Clara installation on the machine that runs the hub service. It has one hub-server process, one database, an optional panel service, and at most one relay room.   |
| **Hub service** | The hub-server process. It carries traffic between your devices and the harnesses they use over the encrypted WebSocket.                                               |
| **Hub panel**   | The authenticated dashboard served by the optional panel service on the hub machine. The host uses it to add a harness and manage devices. You normally never open it. |
| **Harness**     | The agent runtime Clara connects to. Several can be paired; the active one is the default when a screen does not name a harness.                                       |
| **Adapter**     | The small process on the harness machine that connects it to the hub. It holds the harness credentials.                                                                |
| **Space**       | A container for your work. It holds Projects, so one Space can span harnesses and machines.                                                                            |
| **Project**     | One directory or repository. A Project groups the Locations that reach it, so the same directory can run on several harnesses and can appear in more than one Space.   |
| **Location**    | One harness binding under a Project: a harness plus the directory it runs in. A Project can have several Locations.                                                    |
| **Thread**      | One conversation with an agent. The harness calls its underlying native record a session.                                                                              |
| **Agent**       | The LLM worker or agent definition that produces a reply. This never means the hub.                                                                                    |
| **Model**       | The LLM a thread uses, with an optional variant.                                                                                                                       |
| **Relay**       | The Cloudflare service that lets a browser or adapter reach a hub that is not publicly reachable. It only forwards encrypted frames.                                   |
| **Device**      | A browser or installed app that has paired with the hub. Each device has its own revocable key.                                                                        |

A **Space** is yours. Add a **Project** for each directory Clara should reach,
and Clara keeps the work together even when the folders live on different
machines. A Project's **Location** records which harness runs that directory. There
is no global default harness: every thread runs on the harness that owns its
Location. Settings shows every paired harness so you can configure their models
and agents independently.

## The mailbox

The sidebar groups threads by what they need from you.

| Section       | What is in it                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Attention** | Threads that need a person: a pending approval or question, a failed run, a finished plan, or an idle reply to review. |
| **Working**   | Threads with an active run where the agent is working on a reply.                                                      |
| **Drafts**    | Empty threads and first prompts saved without starting a run.                                                          |
| **Snoozed**   | Threads you postponed.                                                                                                 |
| **Archived**  | Threads you finished or archived on the server.                                                                        |

The sidebar shows the first two as **Attention** and **Working**. Notifications
and other parts of Clara call the same sections Inbox and Outbox.

A violet pulsing mark means a run is blocked on an approval or question, and a
green pulsing mark means it is running. Red marks a failed run, blue a finished
Plan waiting for **Steer** or **Build**, amber a reply to review, and grey a quiet
thread, including snoozed ones. A filled mark is unread and a hollow ring is
already seen, for every state. An Inbox row keeps its own hue and pulses while
its delegated sub-agents are still running. In Clara Desktop, right-click a read
Inbox or Outbox row and choose **Mark as unread** to fill its mark again until
you open the thread. Opening a thread clears its unread mark, including when you
open it from a notification.

The Spaces list shows the same mark beside each inactive Space, including its
filled and hollow forms. When threads in that Space differ, a question comes
first, then unread work, then a running agent, then work you have already seen. A
Space with nothing to report shows no mark.

On a computer, hover a row to archive it with the icon beside its status mark.
On an archived thread, the same icon reopens it. Archived threads are ordered by
when they were archived, and a short centered line a quarter of the sidebar wide
separates threads archived today from older ones; no lines mark earlier days. The
age on each row still shows the last message time. A card also opens from the mark
with the thread's state, mode, project, branch, provider, model, agent, harness,
and host. The mode is the small icon after the state: muted for Plan, highlighted
for Act and custom modes.

The card shows whether the work is merged into the local branch it started from,
such as `main` or a feature branch. It does not matter whether that branch is
pushed or up to date with its remote:

- A green check means there are no uncommitted changes and no commits waiting.
- A red cross counts the changed files and commits that are not there yet. Work
  that was squash-merged or rebased can still show a cross.
- No mark means Clara could not tell.

## The chat screen

- The app header shows the thread title and thread controls. A muted spinning
  circle sits right after the title while the agent is working and turns into
  the red stop button on hover, focus, or press. The title starts at the chat
  column and follows the sidebar edge while it is resized. On a phone, the
  thread header drops the Clara logo and hub-connection control, the control
  moves into the navigation drawer, and the thread controls stay at the right
  of the header.
- A hub-connection control sits beside the Clara logo only when this browser is
  not connected to the hub: it shows **Reconnecting** while the connection opens
  and **Retry** when it has dropped. A harness that is offline or unstable does
  not show it. On a phone it sits beside the logo in the navigation drawer.
- **Cases** (with a case/briefcase icon), **Panel**, **Lab** (desktop only),
  and **Settings** are icon links at the bottom of the sidebar. They open
  full-window without the Space sidebar, and the header's close button returns
  to the thread or Space view you opened them from, or the session's remembered
  thread when opened directly. A warning dot on **Panel** means a harness linked to the current
  Space is outdated or unexpectedly offline; open the panel to inspect or mute
  it.
- The thread renders prompts and replies as Markdown. Each message has a sender,
  a timestamp, and a fold control.
- **Internal output** is hidden by default. Turn it on to see reasoning, tool
  calls, commands, and system reminders.
- The composer docks to the bottom right. It carries the prompt, slash commands,
  mentions, attachments, and a model and settings picker.
- The right panel has Info, Activity, and Files tabs. Info holds collapsible
  Thread info and Usage accordions; Activity holds Tool Calls, Sub-agents, Plan,
  Artifacts, Links, Cases, and Notes; and Files holds Git above the file tree. Every accordion remembers whether it is open. Thread info shows
  the model and harness, Context, Cost, and Activity; its folded Details section
  copies the Thread ID, directory, harness ID, and parent ID, and shows created
  and updated times. Git's summary shows the current branch or detached commit,
  whether its work is in the base branch, a behind count when the base is ahead,
  the worktree, and the primary remote when configured. A total change bar
  compares the base branch with the working tree and shows only the added and
  removed line totals; the Files section lists the individual files. Commits
  sits below it as a collapsed sub-accordion that lists up to ten commits since
  the base branch, scrolls past ten lines, and appears only when it has
  something to list. Tool Calls shows the pair
  terminal with each command's output folded until you select it. The Plan section
  follows the agent's todo list. Markdown files and SVG images opened from
  Files show a rendered preview, with a switch to their source.

## Plan and Act

Some agents work in two stages. A **Plan** run researches and writes a plan.
When it finishes, Clara offers a handoff: **Start work** in the send menu
switches the thread to Act and begins, while typing a message and pressing Send
sends an adjustment back to the planner. A message typed before you choose Start
work becomes the first prompt for the working agent.

## Automation

Messages created by Clara or orchestration are labelled **Automation** and have
no colored border. They are still part of the conversation, but they were not typed by a
person.

## Next steps

- [Spaces and threads](spaces-and-threads.md)
- [Chat and approvals](chat.md)
- [Security and privacy](security.md)
