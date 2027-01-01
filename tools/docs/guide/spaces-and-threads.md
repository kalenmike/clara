---
title: Spaces and threads
description: Find Spaces, work the mailbox, and manage threads.
sidebar_position: 4
---

# Spaces and threads

A Clara Space is a container for your work. It is not a directory. A Space uses
one or more devices, and each device holds projects: a folder or repository you
work in. The same project can be on several devices. A thread is one
conversation in a project. The harness calls its underlying native record a
session.

## Create a Space

Choose **New space** in the sidebar Spaces picker or in Settings → Spaces. Give
it a name; it starts with no Projects.

Open the Space and choose **Add device**, then pick a paired machine or
container. Next, choose **Add project** on that device and enter a folder, or
pick one its harnesses already know. Every harness on the device can use it.

When the device supports it, **Browse** in **Add project** or **Relink folder**
replaces the form with a folder picker at the current folder or your home
folder instead of opening a second dialog. **Back** (in place of Cancel),
Escape, or clicking outside the picker returns to the form with your entries
kept; the dialog's close button closes the whole dialog. Move around with
**Up** and **Home**, or edit the path: type an absolute path, `~`, `~/…`, `..`,
`../…`, or `./…` and press Enter or choose **Go**; a blank path or `~` goes home.
A path Clara cannot open stays in the field with the error and **Retry** so you
can fix it.
**Use this folder** fills in the folder and returns to the form without saving
yet, and stays disabled until a typed path has been opened.

Hidden folders start hidden each time the picker opens; Clara does not remember
the choice. The eye or eye-slash button shows or hides them, and a folder that
holds only hidden folders has its own state instead of looking empty.
**New folder** accepts a relative path such as `work/app` and creates any
missing parent folders in one step. If the device is offline or its harness
cannot browse, type the path; Clara saves it and links it when the device
reconnects.

### Copies of the same repository

If you add a folder that is a copy of a repository already in the Space, Clara
asks whether to merge them. It also offers this when two existing projects turn
out to be the same repository.

- **Merge** gives the copies one project with the same threads and Cases. Your
  files don't change. Merging can't be undone.
- **Keep separate** leaves two projects. Choose it if you use each copy for
  different work, such as development and a live deployment. Clara won't ask
  about that project again.

The same directory and harness project can be added to more than one Space.
Each Space keeps its own Project and Location, and each one shows the work from
the shared harness project. Removing or renaming one Space's Project does not
change the other. Threads are shared this way, but Cases are not: each Space keeps
its own.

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
section to switch to it; Clara reopens the thread you last had open in that
Space during the current app session, or its start view when you have not opened
one there yet. The same session memory brings you back to the thread you had open
after you close Settings, Cases, Running, Panel, or Lab, or return with the Clara
mark; a screen opened from a Space start view returns there instead. Closing or
reloading the client forgets those threads and routes, and they never carry over
to another client. On a phone the navigation drawer stays open
after choosing a Space that opens its start view, so you can pick another or open
one of its threads. Drag a Space by its icon to reorder the list, or focus
the Space and press `Alt+ArrowUp` or `Alt+ArrowDown`; reordering does not switch
the Space you are viewing. Press `Alt+1` through `Alt+5` to open the Space in
that slot; the numbers follow this saved order, and they even work while the
composer has focus. The Space you are viewing always stays in the list. At five, the picker disables the other Spaces; opening a Space outside the
kept list adds it and drops the first one. To keep the same list and order on
your other devices, turn on **Settings → Sync → Spaces** on each one. **Spaces** sits above the **Threads** heading and
its search, filter, and new-thread controls, with a divider between them. Every active Space
stays visible, including one that does not have any threads yet; the filter
beside **New space** in Settings → Spaces reveals archived Spaces. Choosing a different Space opens its remembered thread or, without one, its start
view, where you can start a new thread or pick up recent work. Choosing the
Space you are already viewing opens its start view placeholder so you can return
to it without losing the remembered thread. The settings button beside **New
thread** opens that Space's settings; it
stays available when the selected Location's harness is offline, so you can
check what is going on. The
placeholder sits over a faint, palette-colored rain where each glyph falls
straight down. Swipe through it to knock rain away: what you hit scatters and
keeps falling from where it ends up, and the rest just falls. Click to pour a
little more rain out of the pointer, or hold to keep pouring; the rain itself
cannot be selected or dragged, while the placeholder content stays selectable.
To turn it off on this device, use **Use animated background** in **Settings →
Appearance**. The setting applies inside threads too; see [Background animation](chat.md#background-animation).

The filter button beside the sidebar search opens the **Thread filter** dialog
for the open Space. It builds one custom filter per Space from a root group and
one or more groups. The root chooses **Match all** or **Match any** of its
groups, and each group independently chooses **Match all** or **Match any** of
its conditions. Groups hold conditions rather than nested groups in this phase.
A condition chooses a field, an operator, and, where needed, one or more values:
Project, Harness, and Device use **is one of** or **is not one of**, while Case
uses **is any of**, **is none of**, **has a Case**, or **has no Case**. Values
within a condition are alternatives. Device choices use the Space's current
devices, and Case filtering uses the thread's recorded Case when available.

Changes stay as a draft inside the dialog. **Apply filter** applies them,
**Cancel** discards them, and **Clear filter** removes the filter. The dialog
also contains the **Group by project** display switch. While a filter is active,
its button shows a marker; open the dialog again to edit or clear it. When the
filter hides every loaded thread, the list offers **Show all threads**, which
clears the filter. The filter applies to the thread rows already loaded in the active and
archived sections, just as the previous project filter did; section counts and
bulk-action scope follow the visible rows. It does not change where a new thread
starts. Pinning a filter or adding sidebar shortcuts is not part of this phase.
Clara remembers the filter for each Space on this device, so another Space or
browser keeps its own; a previously saved project filter becomes a Project
**is one of** condition for its selected Projects.

Open **Settings → Spaces** to see every active Space inside the Spaces card.
The filter beside **New space** reveals archived Spaces. A Space card shows its
Project summary, last activity, and active and archived thread counts. Choose a
card to open its detail; an **All Spaces** breadcrumb in the first card returns
to the list. The detail covers the Space's Projects and startup script, plus a
details card for its ID and timestamps; its threads stay in the sidebar.

The edit button on the Space icon opens a dialog for a custom image or an avatar
color. The detail lists each device with its harnesses, then the projects on it with
their paths. A link mark shows that a project is on other devices too; point at it
to highlight them. Offline devices and harnesses are dimmed. The Space carries its own name, icon, avatar color, and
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
- **Make Space default** sets where new threads start when no project has been
  used yet, or when the last one is offline.
- **Use this device by default** appears when the project is on several devices.
- **Relink folder** points the project at a folder that moved. The device must be
  online. Threads, history, and settings stay, and no files are moved. A folder
  that Clara can no longer find shows **Folder missing** with a **Relink** button.
- **Move to another Space** takes the project out of this Space and into another
  one, with its Cases, threads, and saved history. If the other Space already has
  the same folder on the same device, the two projects are combined, which can't be
  undone. To use a project in both Spaces, add its folder to the other Space
  instead of moving it.
- **Remove from** a device keeps the project on its other devices.
- **Remove from Clara** unlinks the entire project. Threads stay in the harness and
  saved history is kept, but its Cases in this Space are deleted. Move the project
  instead if you want to keep them.
- **Delete project and threads** permanently deletes the Project, its Cases, and
  all of its thread history saved in Clara, for every harness. Clara also asks each
  harness to delete its own threads. Only the included OpenCode adapter can do
  that; Claude Code, Pi, Antigravity, and offline harnesses keep the copies they store
  themselves. Work shared with another Space is left alone.

None of these touch the files in the directory.

## Work the mailbox

Threads are grouped into five sections:

- **Attention** — needs you; always expanded.
- **Drafts** — local drafts with text on this device, and first prompts saved without starting a run.
- **Working** — the agent is working on a reply.
- **Snoozed** — postponed until the snooze time ends.
- **Archived** — finished.

Attention and Drafts come first. Attention is always expanded, so it never hides
what needs you; the other sections open and close. Working, Snoozed, and
Archived stay at the bottom of the sidebar, below a spacer that shrinks as
sections open. Attention and Working always show; Drafts, Snoozed, and Archived
appear only while they hold threads. Expanding a section gives it its full
height without squeezing the others; when the top list is taller than its
space, it scrolls on its own so the bottom sections stay in view, and a long
bottom list scrolls within its own area. Each section's count follows its label
after a middle dot, such as **Attention · 11**; a section with no threads shows
no count. An empty Attention shows a muted dotted tray outline instead of rows,
and an empty Working shows nothing below its heading.

The sidebar keeps each thread's mailbox section current from live agent activity
and from the newest messages loaded when you open the thread. A thread with no
saved mailbox summary yet stays in Attention until you open it or new activity
arrives; Clara does not load its messages just to sort the sidebar.

On a wide screen, the toggle at the right edge of the sidebar's header hides the
sidebar. While it is hidden, choose the Clara logo or name in the header to show it
again. On other screens, such as Settings, the logo still returns you to your chat.

The **Thread filter** dialog also contains the **Group by project** switch.
Turn it on and every section splits into project headings in your Space's
order, named with the Project's custom name, label, or folder name;
threads whose project is not known gather under **Other**. A project heading
only appears while it holds threads, and its thread count sits beside the name.
Click a heading to collapse or expand its threads; Clara remembers the switch
and each collapsed heading on this device. Each Attention heading has a **+**
button that starts a new thread in that Project when its machine is online.

Each row ends its title line with one status mark that says why it needs you, or
why it is quiet; [Concepts](concepts.md) explains the colors. A row keeps its
hue and pulses while its delegated sub-agents are still running or a background
task it started is still working.

Below the title, a row shows when it last changed in a short form, such as `5m`,
`3h`, or `2d`, then the month and day after a week. When the Space has
more than one Project, the row also names its Project, such as `doggyfood · now`.
The name is the Project's custom name, then its Location label, then its folder.
A thread that runs in a harness worktree keeps naming its Project rather than
the worktree folder, which is usually named after its branch; hover the
status mark to see the active branch. On a touch screen, tap the status mark to open the same
info card without opening the thread. With **Group by project** on, rows drop
that line because the heading already names the Project. Drafts and threads
whose Project is not known yet keep just the time.

Delegated sub-agent runs do not appear as separate mailbox rows. Open the thread
that started them to see its **Sub-agents** section on the right panel's **Activity** tab.

Choose the search icon beside the filter button to expand the search box. It
filters by title and expands every collapsible section while it is active.
Threads already in the sidebar filter as you type, and older matches from the
server join them a moment later; the search icon spins until they arrive.
Clearing with its close button or Escape closes the search, while deleting the
text with Backspace leaves it open. Clicking or tapping outside an empty search
closes it too; a search with text stays visible until you clear it. Archived
loads 20 threads at a time; **Load more** at the bottom of the section fetches
older ones.

## Start a thread

1. Choose the plus button beside the sidebar search. The composer opens in the
   project you last used in this Space, or in the Space's default project.
2. To work somewhere else, choose the project button in the composer and pick
   another project or device. Your text and attachments move with it.
3. Type a prompt and send it. Until the first prompt is sent or saved as a
   draft, the draft stays on this device and you can still switch the project,
   harness, and model. Sending creates the thread and moves it to Working while
   the agent works.
4. When the reply arrives, the thread moves to Attention if it needs review.
5. Continue in the composer, or choose **Archive** in the right panel's thread
   actions to archive the thread.

While **Group by project** is on, an Attention project heading's **+** starts a thread
in that Project; it is dimmed while the Project has no online machine.

If the project you last used is offline, Clara opens the Space's default project
instead, and the project button turns amber. Point at it or open it to see why.
If the same project is online on another device, Clara stays in the project and
points out the device change. Pick a project, or just send, to accept it. When
nothing in the Space is online, the plus button is disabled.

A new thread starts on the most recent model used on the chosen harness. If
that harness has no earlier thread, Clara starts on the harness default. Sending
or saving the first message fixes the project and harness; later model switches remain
available. The thread follows your **Default mode** setting for the chosen harness. Hidden
models are not inherited.

Unsent drafts belong only to the browser that made them; they are not saved to
the hub or shown on another device. A draft with text appears in this browser's
**Drafts** section, while an empty draft waits in the composer. Clara keeps one
empty, untitled draft per browser: if you type nothing and choose **New** again,
the same draft opens with its settings reset. If the empty draft is in another
project, a new local draft replaces it. Once a draft has text or attachments,
**New** leaves it alone and opens another. Clara never removes a draft just
because you left it.

## Save a first prompt as a draft

Before the first agent reply, the send button's menu offers **Save as draft**.
This is the only action that saves an unsent prompt to the hub. Clara stores the
prompt, renames an untitled thread from its opening words, and leaves it in
Drafts with a **Start** card. Start delivers the draft and begins the run.

## Snooze, archive, and reopen

- The buttons at the bottom of the right panel **Fork**, **Snooze**, delete, or
  **Archive** the open thread. They stay in place on every tab and match the
  height of the buttons along the bottom of the app. An archived
  thread shows **Reopen** instead of Snooze and Archive. A thread that is still
  working hides **Snooze**, and an empty draft offers only the delete button.
- Before it archives a thread, Clara checks whether the work is finished. If
  there are files that are not committed, commits that are not in the branch
  the work started from, a worktree that still exists, or an agent that is
  still working, it lists them and asks. Choose **Archive anyway**, **Ask the
  agent to finish** to have the agent commit, merge, and clean up instead, or
  **Cancel**. Finished work archives without a question, and so does a thread
  whose machine is offline. Work that was squash-merged or rebased still
  counts as not merged. Archiving a selection of threads skips the check.
- On a touch screen, swipe a thread row left to reveal **Archive**, or **Reopen**
  for an archived thread, then tap the revealed button. Swiping right, scrolling,
  or opening another thread closes it; a swipe alone never archives.
- In Clara Desktop, right-click a thread row for **Snooze** (or **Remove from
  Snoozed**), **Archive** (or **Reopen**), and **Delete**. A working row hides
  **Snooze**, and a draft offers only **Delete**. Delete asks for confirmation
  first. On a read Attention or Working row that is not open, the menu also offers
  **Mark as unread**; opening the thread clears that mark.
- Shift-click rows, or press Shift+Enter on a focused row, to select a range.
  Right-click any selected row to snooze, archive, or delete the whole selection.
  The menu offers only actions every selected row can take, so a draft hides
  Snooze and Archive and a working row hides Snooze. It uses plural labels and
  asks for confirmation before applying the action. Right-clicking a row outside
  the selection selects only that row.
- Archiving a thread or a selection moves it to Archived immediately. Any thread
  that could not be archived returns to where it was, and Clara asks you to try
  again.
- **Archive** in the right panel's thread actions archives the thread without
  renaming it. Archiving a thread also archives the sub-agent runs below it, and
  reopening the thread restores them.
- A snoozed thread returns on its own, marked unread, when the snooze time ends.
  Choose from 30 minutes to 1 week in **Settings → Preferences → Snooze time**;
  the default is 1 day. The choice applies to all your devices and to threads
  that are already snoozed.
- **Reopen** appears in the right panel's thread actions on an archived thread,
  and **Unsnooze** appears on a snoozed one; either clears that state without
  sending a new message.
- A thread returning from Snoozed or Archived appears at the top of Attention
  as a new arrival, while the age under its name continues to show when it last
  received a message.
- Older Attention rows can fade in the sidebar without changing their state. Choose
  **Settings → Preferences → Attention dimming** to set when they dim, or leave it
  off. Selected and hovered rows return to full contrast, and unread or
  attention marks stay visible.
- Replying, starting work, saving a draft, or answering a question clears a
  snooze or archive automatically.

## Resume interrupted threads

A thread stops partway when its adapter stops, updates, or crashes, or when the
computer it runs on shuts down. Turn on **Settings → Preferences → Resume
interrupted threads** to have Clara continue those threads when the adapter is
back. The setting is off by default and applies to all your devices.

- Each thread picks up with a **Resumed after an interruption** note in its
  transcript. Clara asks it to check the last step before repeating it.
- Threads you end while closing Clara Desktop continue when you open it again.
- Threads you stop yourself stay stopped, and archived threads are never resumed.
- Threads cut off more than 24 hours ago stay stopped.

Resumed threads use tokens and can run tools while you are away. Their usual
permission settings still apply.

## Rename or delete

The thread header can rename the thread. Renaming changes only the Clara title;
the harness session underneath is unchanged.

To delete one thread, use the trash button at the bottom of the right panel and
confirm the dialog. To delete several, select rows with Shift-click or Shift+Enter, then press Delete or
Backspace. A confirmation lists the count. The dialog closes as soon as you
confirm. Clara removes the thread right away even when its harness is offline,
and finishes deleting the harness copy later when the harness is available
again. If a single delete fails because Clara or the connection could not be
reached, the message shows why. A bulk delete names the failed threads and each
reason, and keeps those rows selected. Deleting the open thread returns to the
Space's start view once it succeeds if you are still viewing it. If you have
moved to another thread by then, Clara leaves you where you are. The open Space
stays unchanged.

## Move a thread to another location

In the right panel's **Info** tab, open **Thread info → Details** and choose
**Directory** to switch the thread to another
Location of the same Project on the same harness. The conversation stays
intact; the agent resumes in the chosen folder. Offline Locations and the
thread's current Location are disabled.

If the folder a thread was using no longer exists, for example because a git
worktree was removed, sending a message or using another thread action
automatically moves the thread to the Project's main or default Location on the
same harness and retries once. If Clara cannot choose a Location, add or relink
one for that Project, then choose **Directory** under **Thread info →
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
Space, newest updates first. Choose a row to open that thread. When the Space
has open Cases, the card also shows up to three recently updated Cases above the
recent threads, each linking to its Case and showing when it last changed; the
Cases section is hidden when there are none. The recent-threads section and its
header are also hidden when the Space has no recent threads, while the progress
line stays visible.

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
saved transcripts stay on disk, and known threads remain in their Space and
Project lists from the hub's saved index. The hub captures activity as threads are created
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

The hub's saved thread index is merged with whatever the adapters return, so
saved threads appear in the normal Space and Project thread lists with a
**Saved** flag even when other adapters are still answering, or when an adapter
is offline, removed, or the Space has no current locations. The sidebar draws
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
record the hub keeps, with replaced rows marked **Superseded**. Opening it never changes the live conversation or adds
superseded rows to the current transcript.

## See Cases

Choose **Cases** in the icon links at the bottom of the sidebar. Cases opens
full-window, so the Space sidebar is not shown and the header's close button
returns to where you opened it, including the thread you had open; when opened
directly it returns to the remembered thread. It follows the Space you opened
last, across all of that Space's
Projects and harnesses. To switch Spaces, open another one from **Chat** and
return to Cases.

The Cases page has no separate raw thread list. Open a thread from the sidebar or
search to read its conversation; archived and snoozed threads stay in their
sidebar sections. See [Cases](cases.md) to create a Case, link threads, write
logs, or edit details.

## Related

- [Chat and approvals](chat.md)
- [The reply composer](composer.md)
- [Notifications](notifications.md)
