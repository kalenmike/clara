---
title: Spaces and threads
description: Find Spaces, work the mailbox, and manage threads.
sidebar_position: 4
---

# Spaces and threads

A Clara Space is a container for your work. It is not a directory. A Space holds
Projects, and a Project is one directory or repository grouped across harnesses.
Each Project has one or more Locations, one per harness that can run work in its
directory. A thread is one conversation in a Location. The harness calls its
underlying native record a session.

## Create a Space

Choose **New space** in the sidebar Spaces picker or in Settings → Spaces. Give
it a name; it starts with no Projects.

Open the Space and choose **Add project**. Pick a paired harness, then enter a
directory and an optional label, or import an existing harness project. When the
harness supports it, **Browse** opens a folder picker at the current directory
or your home folder. Move around with **Up** and **Home** through the
folders-only list, then choose **Use this folder** to fill the canonical path.
**New folder** accepts a relative path such as `work/app` and creates any
missing parent folders in one step. If the harness is offline or its adapter
does not support browsing, type the directory path manually; **Browse** and
**New folder** are disabled. The same directory on another harness becomes
another Location of the same Project.
Menus and Project rows show a Project's custom name, then a Location label, then
the folder name. When a Space has several Projects,
**New thread** lists each by that name, adds a VCS chip when one is
detected, and shows the machine below it; hover a row to see its harness marks,
their online state, and the full path. If a harness is offline, Clara still
saves the Project and links its Location when the harness reconnects. Use
**Sync** after a directory moves or a harness comes online again.

The same directory and harness project can be added to more than one Space.
Each Space keeps its own Project and Location, and each one shows the work from
the shared harness project. Removing or renaming one Space's Project does not
change the other.

## Find a Space

The Spaces picker sits in the **Spaces** header, to the right of the title, and
opens a searchable list where you choose up to five Spaces to keep close. The
header always shows and always collapses: with one Space or none, the chevron
still closes the list, and an empty section shows **No spaces selected** so the
picker stays reachable. Kept Spaces appear in the sidebar's **Spaces** section in the
order you set: the Space you are viewing is highlighted, and the others show a
small mark for a question, a failed run, a ready plan, or a reply, or while one
of their agents or sub-agents is still running. Delegated sub-agent runs set only
the running mark, never a question, plan, failure, or unread mark. These are the
same marks threads use: violet for a question, red for a failed run, blue for a
ready plan, amber for a reply, and green while an agent runs. A filled mark is
unread and a hollow ring is already seen. Choose a Space in that
section to switch to it; on a phone the navigation drawer stays open after you
choose a Space, so you can pick another or open one of its threads. Drag a Space by its icon to reorder the list, or focus
the Space and press `Alt+ArrowUp` or `Alt+ArrowDown`; reordering does not switch
the Space you are viewing. Press `Alt+1` through `Alt+5` to open the Space in
that slot; the numbers follow this saved order, and they even work while the
composer has focus. The Space you are viewing always stays in the list. At five, the picker disables the other Spaces; opening a Space outside the
kept list adds it and drops the first one. **Spaces** sits above the thread
groups, with a divider and then the search row between them. Every active Space
stays visible, including one that does not have any threads yet; the filter
beside **New space** in Settings → Spaces reveals archived Spaces. Choosing a
Space opens its start view, where you can start a new thread or pick up recent
work. The settings button beside **New thread** opens that Space's settings; it
stays available when the selected Location's harness is offline, so you can
check what is going on. The
placeholder sits over a faint, palette-colored rain where each glyph falls
straight down. Swipe through it to knock rain away: what you hit scatters and
keeps falling from where it ends up, and the rest just falls. Click to pour a
little more rain out of the pointer, or hold to keep pouring; the rain itself
cannot be selected or dragged, while the placeholder content stays selectable.
The animation icon in the bottom-right corner turns it on or off, with a slash
while it is off, and the choice is remembered on this device. It applies inside
threads too; see [Background animation](chat.md#background-animation).

The filter icon beside the sidebar search opens a list of the open Space's
Projects. Every Project is checked until you uncheck one; the last checked
Project stays checked, and **Show all projects** clears the filter. The filter
changes which threads and section counts you see, and where **New** starts: one
checked Project starts a new thread there, while several open the usual
directory menu. Clara remembers the filter for each Space on this device, so
another Space or browser keeps its own.

Open **Settings → Spaces** to see every active Space inside the Spaces card.
The filter beside **New space** reveals archived Spaces. A Space card shows its
Project summary, last activity, and active and archived thread counts. Choose a
card to open its detail; an **All Spaces** breadcrumb in the first card returns
to the list. The detail covers the Space's Projects and startup script, plus a
details card for its ID and timestamps; its threads stay in the sidebar.

The edit button on the Space icon opens a dialog for a custom image or an avatar
color. The detail groups its Project rows by directory across harnesses: the Project
name, a VCS chip when one is detected, the full path, the
machine, and one harness mark per adapter that can open it. Offline marks stay
visible but dimmed. The Space carries its own name, icon, avatar color, and
startup script; a Project carries its directory, label, and Locations. Clara
stores the startup script but does not run it yet.

The harness can keep more than one harness project record for the same
directory, for example before and after `git init`. Clara combines the threads from every
linked record, so the Project shows all of its work. A Space that spans
harnesses keeps showing the threads it can read: counts from an offline harness
are left out and marked partial, and the card names the harness that is missing.
**Counts unavailable** means no linked harness answered.

## Archive, delete, or remove

The Space menu offers three different actions:

- **Archive space** hides the Space and asks every linked harness to archive its
  harness project data. Restore reverses that. A harness project also used by
  another Space is left alone, so the other Space keeps its work.
- **Delete space** deletes the Clara Space and asks every linked harness to
  delete its harness project data. With the included OpenCode adapter, this
  permanently deletes every harness session in the linked harness project
  records; the harness project record may remain. A harness project also used by
  another Space is left alone.
- **Remove from Clara** deletes only the Clara Space, its Projects, and their
  Locations. Harness project records and harness sessions stay untouched.

Clara always applies its own change and reports any harness that was offline or
does not support the action.

## Change or remove a Project

Open the Space in Settings → Spaces and use the menu on a Project row:

- **Rename** sets a custom name. Leave it blank to go back to the Location label
  or folder name.
- **Edit locations** changes the label or directory for each harness. The harness
  must be online to change its directory. This changes where Clara looks; it does
  not move files or threads.
- **Remove from Clara** unlinks one harness or the entire Project. Threads stay in
  the harness and saved history is kept. Removing the entire Project, or its last
  harness, also deletes its Cases.
- **Delete project and threads** permanently deletes the Project, its Cases, and
  all of its thread history saved in Clara, for every harness. Clara also asks each
  harness to delete its own threads. Only the included OpenCode adapter can do
  that; Claude Code, Pi, and offline harnesses keep the copies they store
  themselves. Work shared with another Space is left alone.

None of these touch the files in the directory.

## Work the mailbox

Threads are grouped into five sections:

- **Inbox** — needs you; always expanded.
- **Drafts** — empty threads or saved first prompts.
- **Outbox** — the agent is working or still owes a reply.
- **Snoozed** — postponed.
- **Archived** — finished.

Inbox and Drafts come first. Inbox is always expanded, so it never hides what
needs you; the other sections open and close. Outbox, Snoozed, and Archived sit
at the bottom of the sidebar, below a spacer that shrinks as sections open.
Inbox and Outbox always show; Drafts, Snoozed, and Archived appear only while
they hold threads. Expanding a section gives it its full height without
squeezing the others; when the list is taller than the window, one scrollbar
moves through all five. When Inbox is empty, it says **Nothing to review** and
hides its count.

The sidebar keeps each thread's mailbox section current from live agent activity
and from the newest messages loaded when you open the thread. A thread with no
saved mailbox summary yet stays in Inbox until you open it or new activity
arrives; Clara does not load its messages just to sort the sidebar.

The filter beside the sidebar search also has a **Group by project** switch.
Turn it on and every section splits into project headings in your Space's
order, named with the Project's custom name, label, or folder name;
threads whose project is not known gather under **Other**. A project heading
only appears while it holds threads, and its thread count sits beside the name.
Click a heading to collapse or expand its threads; Clara remembers the switch
and each collapsed heading on this device. Each Inbox heading has a **+** button
that starts a new thread in that Project when its machine is online.

Each row ends its title line with one status mark that says why it needs you, or
why it is quiet; [Concepts](concepts.md) explains the colors. An Inbox row keeps
its hue and pulses while its delegated sub-agents are still running.

Below the title, a row shows when it last changed in a short form, such as `5m`,
`3h`, or `2d`, then the month and day after a week. It always shows a small
mode icon just before the time: Plan is muted, while Act and custom modes
use the theme highlight. When the Space has more than
one Project, the row also names its Project, such as `doggyfood · now`.
The name is the Project's custom name, then its Location label, then its folder.
A thread that runs in a harness worktree keeps naming its Project rather than
the worktree folder, which is usually named after its branch; hover the row to
see the active branch. With **Group by project** on, rows drop that line because
the heading already names the Project. Drafts and threads whose Project is not
known yet keep just the time.

Delegated sub-agent runs do not appear as separate mailbox rows. Open the thread
that started them to see its **Sub-agents** section on the right panel's **Info** tab.

The search box filters by title and expands every collapsible section while it
is active. Threads already in the sidebar filter as you type, and older matches
from the server join them a moment later; the search icon spins until they
arrive. Archived loads 20 threads at a time; **Load more** at the bottom of
the section fetches older ones.

## Start a thread

1. Choose the plus button beside the sidebar search. With the Project filter set
   to one Project, Clara starts there immediately. Otherwise, when the visible
   Projects have more than one directory, a menu lists each directory once;
   directories with no online harness are shown disabled. Otherwise Clara starts
   in the directory the Space last used.
2. If more than one connected harness can open that directory, Clara starts on
   the harness from the newest thread there and the last model used on that
   harness. If there is no usable recent harness, choose one and a model first.
3. Type a prompt and send it. Until the first prompt is sent or saved as a
   draft, you can still switch the harness and model without losing what you
   typed. The thread moves to Outbox while the agent works.
4. When the reply arrives, the thread moves to Inbox if it needs review.
5. Continue in the composer, or choose **Done** from its send menu to archive
   the thread.

While **Group by project** is on, an Inbox project heading's **+** starts a thread
in that Project; it is dimmed while the Project has no online machine. The plus
button beside the search and its directory menu work the same as before.

Clara remembers the Location you chose for each Project. A directory that only
one harness can open still starts immediately. A multi-harness directory uses
the harness from its newest thread, then the Project's remembered Location
when it belongs to that directory. If no recent harness is usable, or the newest
harness is offline, Clara opens the harness picker for another online harness
instead of silently moving work to a different machine. When no harness can open
a directory, its menu row is disabled.

A new thread starts on the most recent model used on the chosen harness. If
that harness has no earlier thread, Clara starts on the harness default. A
model you choose in the picker wins over inheritance. While a thread is an
unsent, unsaved draft, both the harness and model can still be changed. Sending
or saving the first message fixes the harness; later model switches remain
available. The thread follows your **Default mode** setting for the chosen harness. Hidden
models are not inherited.

If you leave a new thread before sending or saving anything, Clara removes it
so it does not pile up under **Drafts**. If an empty untitled draft is already
waiting in the target Project, **New** opens that one instead of adding another,
and any extra empty drafts are cleaned up. A filtered new thread never reuses a
draft from a hidden Project. Notes about an agent or model change do not count as
content; typed text, attachments, and saved drafts keep the thread. Old empty
threads are also cleaned up when you return to the start or Space view.

## Save a first prompt as a draft

Before the first agent reply, the send button's menu offers **Save as draft**.
Clara stores the prompt, renames an untitled thread from its opening words, and
leaves it in Drafts with a **Start** card. Start delivers the draft and begins
the run.

## Snooze, archive, and reopen

- The buttons at the bottom of the right panel **Fork**, **Snooze**, delete, or
  **Archive** the open thread. They stay in place on every tab. An archived
  thread shows **Reopen** instead of Snooze and Archive.
- In Clara Desktop, right-click a thread row for **Snooze** (or **Remove from
  Snoozed**), **Archive** (or **Reopen**), and **Delete**. Delete asks for
  confirmation first. On a read Inbox or Outbox row that is not open, the menu
  also offers **Mark as unread**; opening the thread clears that mark.
- Shift-click rows, or press Shift+Enter on a focused row, to select a range.
  Right-click any selected row to snooze, archive, or delete the whole selection.
  The menu uses plural labels and asks for confirmation before applying the
  action. Right-clicking a row outside the selection selects only that row.
- Archiving a thread or a selection moves it to Archived immediately. Any thread
  that could not be archived returns to where it was, and Clara asks you to try
  again.
- **Done** in the composer's send menu archives the thread without renaming it.
  Archiving a thread also archives the sub-agent runs below it, and reopening
  the thread restores them.
- **Reopen** appears in the send menu on an archived or snoozed thread and
  clears that state without sending a new message.
- Replying, starting work, saving a draft, or answering a question clears a
  snooze or archive automatically.

## Rename or delete

The thread header can rename the thread. Renaming changes only the Clara title;
the harness session underneath is unchanged.

To delete one thread, use the trash button at the bottom of the right panel and
confirm the dialog. To delete several, select rows with Shift-click or Shift+Enter, then press Delete or
Backspace. A confirmation lists the count. The dialog closes as soon as you
confirm while Clara finishes deleting in the background, then reports the
result. Partial failures keep the failed rows selected; deleting the open thread
returns to the Space's start view once it succeeds if you are still viewing it.
If you have moved to another thread by then, Clara leaves you where you are. The
open Space stays unchanged.

## Move a thread to another location

In the right panel's **Info** tab, open **Thread info → Details** and choose
**Move location…** to switch the thread to another
Location of the same Project on the same harness. The conversation stays
intact; the agent resumes in the chosen folder. Offline Locations and the
thread's current Location are disabled.

If the folder a thread was using no longer exists, for example because a git
worktree was removed, sending a message or using another thread action
automatically moves the thread to the Project's main or default Location on the
same harness and retries once. If Clara cannot choose a Location, add or relink
one for that Project, then choose **Move location…** under **Thread info →
Details**.

## Open a thread by its ID

Choose **Copy thread ID** from a thread's menu to get its ID. To open a thread
from an ID, press `Ctrl+P` (or `Command+P` on a Mac), choose **Find thread…**,
paste the ID or a link to the thread, and press `Enter`. The thread opens in its
own Space, whichever Space you are viewing, and archived threads open too.

You can also paste the ID straight into the Master Control search and choose
**Open thread**. This is Clara's thread ID; a session ID from the harness itself
is not recognized.

## Recent threads on the start view

The card below **New thread** lists up to three recent threads in the selected
Space, newest updates first. Choose a row to open that thread.

The colored mark before each title is the same one the sidebar shows. Its color
tells you whether the thread is running, has a question, failed, has a plan
ready, has a reply to review, or is idle. A filled mark is unread and a hollow
one is already seen; hover over it to read the state.

Archived and
snoozed threads stay in their sidebar sections, while drafts can appear in the
list. The line below the list shows how many threads are currently in progress,
or that none are.

## Keep thread history on the hub

In the hub panel, open **Plugins** and turn on **Retained thread
history** (or run `clara history set on` on the hub host). The hub then saves
messages from your threads on the hub itself.
Normal threads still read from their harness adapter first; while the setting is
on, the saved copy supplies **Retained records…**, context reads, and the
fallback transcript when an adapter is offline or cannot answer.

The setting is off by default and applies to the whole hub. Its archive-sealing,
retention, and clear controls appear only while it is on. Turning it off stops
new captures and returns every transcript read to the harness adapters; existing
saved transcripts stay on disk. The hub captures activity as threads are created
and receive messages; it does not backfill every known thread when it starts.
If the adapter is offline, the hub keeps the last saved transcript and catches
up from later activity or a manual **Refresh**.

The history controls also let you set how many days after archiving the hub
seals a thread's saved transcript into compressed older segments (30 days by
default, 0 disables), and a retention age that removes old saved transcripts
and their metadata (off by default). Sealing is safe to rerun and reopening an
archived thread starts new captures in a new segment. Clearing saved history
for all threads or one thread removes only the hub's saved copy and metadata;
the live Clara thread stays intact. Existing saved transcripts remain when you
turn history off, unless you configure retention or clear them explicitly.

When retained history is on and a thread list cannot be read from its adapters
(for example an adapter is offline or removed), saved threads appear in the
normal Space and Project thread lists with a **Saved** flag. The sidebar draws
these rows from hub metadata without loading saved transcripts. Each saved row
uses the user title override, the latest adapter title, or a readable title from
the first user message when neither exists; Clara does not invent a title when no
message is available. Opening a saved row goes to the normal thread view; while
its adapter is unreachable the transcript is read from the hub log, where
pending imports and incomplete captures show their existing states. There is no
separate History page or sidebar destination; old `/history` links return to the
workspace, and archive sealing, retention, and clear controls stay in the hub
panel's **Plugins** view.

When a log-backed transcript is waiting for the thread's first capture, it says
**Importing saved history** instead of showing an empty conversation. Clara
checks briefly while importing, then offers **Refresh** to ask the hub to
capture the thread again. If a capture is incomplete or has a gap or error, the
transcript says **Saved history is incomplete**, names the gap and error
detail, and keeps any transcript that was already saved. With retained history
on, forking a thread opens the new branch with its copied messages immediately;
message forks keep only the conversation up to the selected message, and the
hub keeps the branch in sync with the harness afterward. In the right
panel, **Thread info → Details** offers **Retained records…**: a read-only panel listing every
record the hub keeps, with rows marked **Superseded** clearly apart from
**Current** ones. Opening it never changes the live conversation or adds
superseded rows to the current transcript.

## See agent activity

Choose **Activity** in the icon links at the bottom of the sidebar. Activity
opens full-window, so the Space sidebar is not shown and the header's close
button returns to chat. It opens on **Cases**, which summarizes primary threads;
**Threads** is the raw Inbox and Outbox view described here. See
[Cases](cases.md) for the Cases tab.

The **Threads** tab shows every thread in the Inbox or Outbox for the Space you
opened last, across all of that Space's Projects and harnesses. To switch Spaces,
open another one from **Chat** and return to Activity. Archived and snoozed
threads stay hidden.

Each card shows whether the thread is in the Inbox or Outbox, plus its Space,
Project, harness, agent, model, token total, reported spend, and current plan.
Plans load for the most recently active threads; other cards say **Plan not
loaded** and still open normally. Cards keep their position while you watch, and
new threads appear at the end of their harness section. Harness sections keep
offline or partially unavailable harnesses visible when they belong to the
Space. The page refreshes every ten seconds. Choose **Refresh** to update plans
and thread state immediately.

You can open a thread from any card, whichever harness in the Space runs it.

## Related

- [Chat and approvals](chat.md)
- [The reply composer](composer.md)
- [Notifications](notifications.md)
