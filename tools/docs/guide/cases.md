---
title: Cases
description: Turn primary threads into durable summaries with plans and notes.
sidebar_position: 4.5
---

# Cases

A Case is an optional, durable record of one primary thread: what the work is,
where it currently stands, how it ended, and how much of its plan is complete.
Clara keeps Cases on the hub, so every paired device sees the same summary,
plan snapshot, notes, and linked subthreads. You can also create a Case first,
with a Project and notes, and start its thread when you are ready.

Cases are off until the hub owner enables them.

## Turn on Case management

1. Open the **hub panel** and go to **Plugins**, or run
   `clara cases settings set on` on the hub host.
2. Find the **Case management** card and turn it on. Its settings appear after it is
   on and hide again while it is off.
3. Choose how summaries run:
   - **Same as thread** uses each primary thread's own adapter and model.
   - **Specific adapter/model** uses one paired adapter and a provider/model you
     choose, including a locally hosted model.
4. Adjust the optional thresholds if you want Cases to activate later or
   summaries to run less often. The defaults are three user turns, ten assistant
   messages, and a two-minute minimum gap between summaries.
5. Choose **Save**.

When the target is a specific adapter, Clara loads that adapter's providers and
models. Only online adapters can load a catalog; an offline paired adapter stays
saved and becomes usable again when it reconnects.

If the configured summarizer cannot run, the card shows a warning and summaries
pause. Clara does not quietly switch to another adapter, provider, or model.
Fix the target and save to resume.

## Create a Case yourself

You can plan a piece of work before any thread exists.

1. Open **Activity** and choose **Cases**.
2. Choose **New case**.
3. The dialog shows the active Space. Pick a **Project**; the title and notes are
   optional.
4. Choose **Create case**. It is saved as a **Draft** with no thread yet.

A manual Draft is a place for notes and planning. You can edit its notes and
delete it, but it has no plan, summaries, or close and reopen actions until it
has a thread. When you are ready, open the Case and choose **Start thread**.
Clara uses the Case's Project locations and asks you to choose a harness and
model only when more than one can open the Project. If no location is available,
connect a harness or choose a Project with an online location.

The new thread opens with the Case notes already in the message box, unsent.
Nothing is sent until you write or send the first message, and the notes stay on
the Case. The thread keeps the same Case and follows the normal Draft, Active,
and Closed lifecycle from there.

## Draft, active, and closed

New primary threads created while Case management is on start as **Draft**. A
Case you created yourself also starts as **Draft** and stays there until its
thread activates. A draft usually has a temporary title until the harness reports
one, and it gets no mid-work summaries.

A draft becomes **Active** when the primary thread reaches the configured number
of user turns or switches from Plan to Act. When a Case activates, **Current
state** starts with a short hub-written note that says whether it started from a
confirmed plan or from the conversation reaching the activity threshold. Later
summaries replace that note with a fuller current state. Active Cases receive
summaries after the configured number of assistant messages or when completed
plan items increase. Closing an active Case asks for an outcome summary.

A Case becomes **Closed** when its primary thread is archived or when you close
the Case from its page. Closing archives the primary thread and every linked
subthread. Reopening the Case restores them. A closed Active Case becomes Active
again; an archived Draft returns to Draft until it activates.

Existing Cases stay readable when Case management is turned off. While it is off,
Clara does not create new Cases, run new summaries, activate drafts, or change
Case lifecycle, and it does not backfill Cases for threads created while it was
off. Turn it on to resume new work. Thread headers hide their Case link while
Case management is off.

## Open the Cases view

Choose **Activity** from the sidebar. Activity opens on **Cases**; **Threads**
is the other tab and keeps the raw Inbox and Outbox view. Cases always shows the
active Space, and this view has no Space menu. To use another Space, open it in
Chat first; Activity follows the active Space. When Case management is off,
creating a Case or starting a thread shows a message that points to the hub
panel. Existing Cases stay readable.

Choose **New case** to create a Case yourself. The dialog shows the active Space,
asks for a Project, and accepts an optional title and notes.

The status filter starts by showing every status and remembers your choices on
this device. Tick **Active**, **Draft**, or **Closed** to show one or more
statuses; clear them or choose **Show all statuses** to show everything. Cases
are ordered with active work first, then drafts, then closed Cases.

Each card shows the Case status, Space and Project, current executive summary,
plan completion, subthread count, and when it last changed. The owning harness
appears on the Case page's **Summary timeline** card instead. A Case with no plan
says **No plan** rather than showing 0%. A summary problem is shown on the card
instead of a summary.

The list refreshes on its own; choose **Refresh** to update it immediately. Open
a Case by choosing its title, or open the primary thread from the card.

A linked thread's header also shows a small Case icon beside its title while Case
management is on. Choose it to open that Case directly. Threads without a linked
Case, and every thread while Case management is off, show no icon.

## Read a Case

A Case page shows:

- **Intent**, **Current state**, and **Outcome** summaries from the hub.
- The primary thread's **plan**, with completed and remaining items.
- **Subthreads** linked below the primary thread, each with its own status,
  plan completion, and a link to open it in Chat.
- **Your notes**, which only you edit.
- A **Summary timeline** of stored revisions and their model, plus the Case ID
  and owning harness.
- **Tracker steps** reported by the hub for activation, close, reopen, summary,
  and delete work.

A manually created Draft with no thread yet shows its notes and a **Start thread**
action. Plan, summary, and lifecycle sections wait until the thread exists.

Notes stay on the hub and are not sent to the summarizer by default. Choose
**Save notes** after editing.

A Case page may show **Summary issue** when a summary response could not be used.
List cards show **Summary unavailable** in the same case. A bad response does
not pause other summaries; it is left out of the summary cards and stays in the
Summary timeline with its error. Existing summaries and plan data remain
available.

## Refresh or request plans

- **Refresh plans** rereads the stored plan from the primary thread and updates
  the completion rate.
- **Request plan update** asks the primary thread to review the work and write a
  fresh plan. You can add an optional instruction before sending. The action is
  unavailable on a closed Case.

Both actions refresh the Case when they finish, so the plan and completion rate
change without leaving the page. A manual Draft with no thread has no plans to
refresh or request; choose **Start thread** first.

## Close, reopen, or delete

- **Close Case** archives the primary thread and every linked subthread. Confirm
  first. The Case becomes Closed; an active Case also asks for an outcome summary.
- **Reopen Case** restores the linked threads. An active Case becomes Active
  again; an archived Draft returns to Draft until it activates. Confirm first.
- **Delete Case** deletes the Case and every linked thread. Confirm first; this
  cannot be undone.

A Draft with no thread cannot be closed or reopened; use **Delete Case** to
remove it.

If an action fails for some threads, the Case stays with an error and the failed
threads stay listed. A failed close or reopen can be retried once the harness is
back; if a delete fails, choose **Delete Case** again. Deleting a single
subthread in Chat removes only that subthread's card; deleting the primary thread
deletes the whole Case.

## What stays out of Cases

Cases cover primary threads only. Forks, subthreads, and hidden summary threads
are not Cases. Clara runs each summary in a restricted hidden thread, installs no
tools there, and never shows that thread in Activity, panel thread lists, or
notifications.

## Related

- [Spaces and threads](spaces-and-threads.md)
- [Chat and approvals](chat.md)
- [Settings](settings.md)
