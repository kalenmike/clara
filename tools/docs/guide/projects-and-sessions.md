---
title: Projects and sessions
description: Find projects, work the mailbox, and manage sessions.
sidebar_position: 4
---

# Projects and sessions

A Clara project is a container for your work. It is not a directory. Each
workspace inside a project links it to a directory on one paired harness, so one
project can group several harnesses or several folders. A session is one
conversation in a workspace. Clara calls sessions **Briefs** by default; the noun
is yours to change.

## Create a project

Choose **New project** in the sidebar project selector or in Settings → Projects.
Give it a name; it starts with no workspaces.

Open the project and choose **Add workspace**. Pick a paired harness, then enter
a directory and an optional label, or import an existing harness project. The
same project can hold workspaces on several harnesses, of any kind, on different
machines. Labels are what menus and project rows show, so name a workspace when
its folder name would not say which machine it is on. When a project has several
directories, **New session** lists each by label or folder name, adds a VCS chip
when one is detected, and shows the machine below it; hover a row to see its
harness marks, their online state, and the full path. If a harness is offline,
Clara still saves the workspace and links it when the harness reconnects. Use
**Sync** after a directory moves or a harness comes online again.

## Find a project

The project icon beside the sidebar search opens a searchable list where you
choose up to five projects to keep close. They appear in the sidebar's
**Projects** section: the project you are viewing is highlighted, and the others
show a small mark when they need you, such as a question, a failed run, a ready
plan, or an unread reply, or while one of their agents or sub-agents is still
running. Delegated sub-agent runs set only the running spinner, never a question,
plan, failure, or unread mark. These
marks use the same colors as session status: violet for a question, red for a
failed run, blue for a ready plan, amber for an unread reply, and a muted spinner
while an agent runs. Choose a project in that section to switch to it. The project you are viewing always stays
in the list; choosing a sixth project replaces the one you added longest ago.
**Projects** sits above the session groups, separated from them. With more than
one project its chevron collapses the list; a single project shows on its own
without the header.
Projects without sessions are hidden from the selector by default. Choosing a
project opens its start view, where you can start a new session or pick up recent
work. The settings button beside **New session** opens that project's settings.

Open **Settings → Projects** to see every non-empty project inside the Projects
card. The filter icon at the right of its header reveals empty and archived
projects. A project card shows its workspace summary, last activity, and active
and archived session counts. Choose a card to open its detail; an **All Projects**
breadcrumb in the first card returns to the list. The detail covers the project's
workspaces and settings, plus a details card for its ID and timestamps; its
sessions stay in the sidebar.

The detail groups its workspace rows by directory across harnesses: the label or
folder name, a VCS chip when one is detected, the full path, the machine, and one
harness mark per adapter that can open it. Offline marks stay visible but dimmed.

The harness can keep more than one project record for the same directory, for
example before and after `git init`. Clara combines the sessions from every
linked record, so the project shows all of its work. A project that spans
harnesses keeps showing the sessions it can read: counts from an offline harness
are left out and marked partial, and the card names the harness that is missing.
**Counts unavailable** means no linked harness answered.

## Archive, delete, or remove

The project menu offers three different actions:

- **Archive project** hides the project and asks every linked harness to archive
  its project data. Restore reverses that.
- **Delete project** deletes the Clara project and asks every linked harness to
  delete its project data. With the included OpenCode adapter, this permanently
  deletes every session in the linked project records; the harness project
  record may remain.
- **Remove from Clara** deletes only the Clara project and its workspace links.
  Harness projects and sessions stay untouched.

Clara always applies its own change and reports any harness that was offline or
does not support the action. Removing a workspace from the project detail only
unlinks it from Clara.

## Work the mailbox

Sessions are grouped into five sections:

- **Inbox** — needs you; always expanded.
- **Drafts** — empty sessions or saved first prompts.
- **Outbox** — the agent is working or still owes a reply.
- **Snoozed** — postponed.
- **Archived** — finished.

Inbox and Drafts come first. Inbox is always expanded, so it never hides what
needs you; the other sections open and close. Outbox, Snoozed, and Archived sit
at the bottom of the sidebar, below a spacer that shrinks as sections open.
Inbox and Outbox always show; Drafts, Snoozed, and Archived appear only while
they hold sessions. Expanding a section gives it its full height without
squeezing the others; when the list is taller than the window, one scrollbar
moves through all five. When Inbox is empty, it says **Nothing to review** and
hides its count.
Each row ends its title line with one status mark that says why it needs you, or
why it is quiet; [Concepts](concepts.md) explains the colors. An Inbox row keeps
its hue and pulses while its delegated sub-agents are still running.

Below the title, a row shows when it last changed. When the project has more than
one directory, the row also shows which directory the session last used, such as
`doggyfood · this minute`. The directory name is the workspace label when one is
set, otherwise the folder name. Drafts and sessions whose directory is not known
yet keep just the time.

Delegated sub-agent runs do not appear as separate mailbox rows. Open the thread
that started them to see its **Sub-agents** dock in the right panel.

The search box filters by title and expands every collapsible section while it
is active. Archived loads 20 sessions at a time; **Load more** at the bottom of
the section fetches older ones.

## Start a session

1. Choose the plus button beside the sidebar search. When the project has more
   than one workspace directory, a menu lists each directory once; directories
   with no online harness are shown disabled. Otherwise Clara starts in the
   directory the project last used.
2. If more than one connected harness can open that directory, Clara starts on
   the harness from the newest session there and the last model used on that
   harness. If there is no usable recent harness, choose one and a model first.
3. Type a prompt and send it. Until the first prompt is sent or saved as a
   draft, you can still switch the harness and model without losing what you
   typed. The session moves to Outbox while the agent works.
4. When the reply arrives, the session moves to Inbox if it needs review.
5. Continue in the composer, or choose **Done** from its send menu to archive
   the session.

Clara remembers the workspace you chose for each project. A directory that only
one harness can open still starts immediately. A multi-harness directory uses
the harness from its newest session, then the project's remembered workspace
when it belongs to that directory. If no recent harness is usable, or the newest
harness is offline, Clara opens the harness picker for another online harness
instead of silently moving work to a different machine. When no harness can open
a directory, its menu row is disabled.

A new session starts on the most recent model used on the chosen harness. If
that harness has no earlier session, Clara starts on the harness default. A
model you choose in the picker wins over inheritance. While a thread is an
unsent, unsaved draft, both the harness and model can still be changed. Sending
or saving the first message fixes the harness; later model switches remain
available. The session follows your **Default agent** setting for the chosen
harness. Hidden models are not inherited.

If you leave a new session before sending or saving anything, Clara removes it
so it does not pile up under **Drafts**. If an empty untitled draft is already
waiting in the project, **New** opens that one instead of adding another, and any
extra empty drafts are cleaned up. Notes about an agent or model change do not
count as content; typed text, attachments, and saved drafts keep the session.
Old empty sessions are also cleaned up when you return to the start or project
view.

## Save a first prompt as a draft

Before the first agent reply, the send button's menu offers **Save as draft**.
Clara stores the prompt, renames an untitled session from its opening words, and
leaves it in Drafts with a **Start** card. Start delivers the draft and begins
the run.

## Snooze, archive, and reopen

- The session header's more menu can **Snooze session**, and on an archived
  session it shows **Reopen** instead of Archive.
- In Clara Desktop, right-click a session row for **Snooze** (or **Remove from
  Snoozed**), **Archive** (or **Reopen**), and **Delete**. Delete asks for
  confirmation first. On a read Inbox or Outbox row that is not open, the menu
  also offers **Mark as unread**; opening the session clears that mark.
- Shift-click rows, or press Shift+Enter on a focused row, to select a range.
  Right-click any selected row to snooze, archive, or delete the whole selection.
  The menu uses plural labels and asks for confirmation before applying the
  action. Right-clicking a row outside the selection selects only that row.
- **Done** in the composer's send menu archives the session without renaming it.
- **Reopen** appears in the send menu on an archived or snoozed session and
  clears that state without sending a new message.
- Replying, starting work, saving a draft, or answering a question clears a
  snooze or archive automatically.

## Rename or delete

The session header can rename the session. Renaming changes only the Clara title;
the harness session underneath is unchanged.

To delete one session, use the header menu and confirm the dialog. To delete
several, select rows with Shift-click or Shift+Enter, then press Delete or
Backspace. A confirmation lists the count. The dialog closes as soon as you
confirm while Clara finishes deleting in the background, then reports the
result. Partial failures keep the failed rows selected; deleting the open session
returns to the project's start view once it succeeds, leaving the open project
unchanged.

## Monitor the Inbox

**Monitor Inbox** on the start view jumps to the newest Inbox session. While it
is on, Clara advances after Done, Send, Build, or saving a draft. It also opens a
session that newly enters the Inbox while the start view is open.

The switch reports how many agents are working in the project's Outbox.

## See agent activity

Choose **Activity** in the icon links at the bottom of the sidebar. Activity
opens full-window, so the project sidebar is not shown and the header's close
button returns to chat; it shows every session in the Inbox or Outbox
for the project you opened last, across all of that project's workspaces and
harnesses. To switch projects, open another one from **Chat** and return to
Activity. Archived and snoozed sessions stay hidden.

Each card shows whether the session is in the Inbox or Outbox, plus its project,
harness, agent, model, token total, reported spend, and current plan. Plans load
for the most recently active sessions; other cards say **Plan not loaded** and
still open normally. Cards keep their position while you watch, and new sessions
appear at the end of their harness section. Harness sections keep offline or
partially unavailable harnesses visible when they belong to the project. The
page refreshes every ten seconds. Choose **Refresh** to update plans and session
state immediately.

You can open a session from any card, whichever harness in the project runs it.

## Related

- [Chat and approvals](chat.md)
- [The reply composer](composer.md)
- [Notifications](notifications.md)
