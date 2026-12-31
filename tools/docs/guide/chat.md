---
title: Chat and approvals
description: Read replies, follow tool work, answer approvals, and steer a run.
sidebar_position: 5
---

# Chat and approvals

The chat view streams the conversation and pauses when the agent needs a
decision. You can read at your own pace; a running thread keeps filling in.

## Read the thread

Messages sit in a centered column that keeps lines readable on a large monitor.
Under each one, a muted line names the sender and how long ago it was sent;
replies add the agent and token usage. Hover the time to see the full date. Your
own messages have a left border in the active theme's accent color. A full line separates
messages from different senders, such as you and the agent. A short
centered line separates messages in a row from the same sender, so they read as a
group.

Select the muted line, or the arrow that appears when you hover a message, to
fold or open it. A collapsed message shows a one-line summary
above just the sender and a short time, such as `you · 2m`. The summary keeps
bold, italic, and code styling, and shows links as plain text. When the summary
shows only the start of a longer message, it ends with an ellipsis even if the
text fits, so a short heading is not mistaken for the whole message.
A reply that used one tool shows the call with its path or command, with paths
trimmed from the start when long and commands from the end. A reply that used
several counts each kind instead, such as `Thinking, shell ×3, edit`, in the same
colors as the expanded calls. When a reply has both text and tool calls, the
counts sit on a second line under the text. Prompts and replies
render as Markdown, and single line breaks in prompts are preserved.
Links open in a new tab in your browser, and in your default browser in Clara
Desktop. Hover a link to see its full destination in a tooltip.
Tables fill the message width: columns expand to fit their content and wrap
once the table reaches the edge of the message, and only content that cannot
shrink scrolls horizontally.
Older messages start collapsed so the newest reply is visible. A chat opens at
its newest output and stays where you leave it while you read. New output does
not move the view; sending a prompt or using the message arrows brings you back.
The fold control in the composer header collapses every message; once they are
all collapsed it expands them again, and its icon shows which action comes next.

The header shows the thread title and thread controls. When the right panel is
open beside the thread on a wide screen, a divider continues its edge up through
the header so the title stays with the thread column while the panel's
**Info**, **Related**, **Activity**, and **Files** tabs sit in the header row beside
the panel toggle. The toggle is a right-panel outline with an arrow inside it:
the arrow points left when clicking opens the panel and right when clicking
closes it. It highlights only on hover or keyboard focus, not while the panel is
pinned open. The **Related** tab stacks collapsible **Artifacts**, **Links**,
**Cases**, and **Notes** sections in that order. **Cases** lists every Case
containing the thread, with its description, counts, archived state, and a link
to open the Case; the plus in its header (**Add to case**) links the thread to
another Case or creates one. The **Activity** tab stacks collapsible **Tool Calls**, **Sub-agents**, and
**Plan** sections in that order.
The panel always belongs to the thread on screen: switching threads replaces its
contents, resets its scroll position, and loads that thread’s Notes instead of
keeping the previous thread’s panel. On a narrower screen the panel opens as a
full-width sheet with a close button; if you shrink the window while the docked
panel is open, Clara hides it instead of leaving the sheet over the thread.
On a phone the thread header drops the Clara logo and
hub-connection control; that control moves into the navigation drawer beside its
logo, while the thread controls stay at the right of the header. Right after the title sits a small spinning circle
while the agent, its sub-agents, or background work it started is still active; hovering over, focusing, or pressing it shows the red stop button only while a run or sub-agents can be stopped. When only a background task remains, the spinner explains that the thread is waiting without offering a stop action. When nothing is left, a small
moon marks the thread as idle; it performs no action, and hovering or tapping it
explains the state.
While you are at the very bottom of a thread, it follows new output as it
arrives. Scroll up and it stays where you put it; scroll back to the very bottom,
or send a message, to follow again.

The arrows in the composer header, just left of the pin, step through messages;
a press first brings the top of the message at the top edge into view, including
the newest message when you are at the bottom. Double-press to jump to the
newest output or the top of the loaded history.

System notices use the same layout as messages, with a category where the
sender name usually sits: **Announcement**, **Navigation**, **Plan**, **Skill**,
**Model**, **Agent**, or **Compaction**. Question answers and confirmation
handoffs are things you chose, so they use the normal **You** row; an expanded one
adds its category beside the name: **Questions** or **Confirmation**. The active
theme's accent color marks the left edge of your rows. When a thread
moves to another folder, a **Navigation** row names the new folder at the
**Debug** level. Each row shows its first line and expands to the full text.

## Choose what the thread shows

Use the **Verbosity** control in the composer header to choose how much extra
detail the thread shows. Prompts, replies, provider errors, approvals, question
answers, background task results, and plan or confirmation notices always appear; two extra levels can be
turned on independently. The menu closes after each choice, so open **Verbosity**
again to change the other level:

- **Activity** adds the agent's thinking, tool calls and their results, shell
  commands, skill notices, and notices from the agent's harness. Each tool call is a small line like **Thinking**, with
  its status and time at the right; it expands to show input and output (see
  [Tool call details](#tool-call-details)). Name colors hint at what a
  call can do: warm for commands and edits, cool for reading, searching, the web,
  and thinking.
- **Debug** adds navigation between folders, model and agent switches, context
  compaction, and system reminders.

**You** marks only the messages you sent. Input that came from somewhere else
is labelled **Agent**, **Automation**, or with the harness's name. When a
background task finishes, a single line shows whether it completed, failed, or
stopped; open it for the command, output file, and any result.

When you run a command such as `/review for web`, your message shows the command
name as a small label with the rest of your text beside it. If the command loads
a skill, a **Skill** row follows at the **Activity** level; expand it to read the
skill's instructions. Commands cannot be edited after sending.

The token line reads like `77.3K in (95% cached) · 2.3K out`. **In** is the whole
prompt sent to the model, and the percentage is the part served from the prompt
cache. A line that covers several steps adds up the prompt of each one, so it can
be larger than the context window.

Token and cost totals from hidden steps roll into the next visible reply, so
turning **Activity** off does not lose usage. Hiding steps never changes what
history is fetched: scrolling up keeps loading earlier pages until a visible
prompt or reply appears, even when several pages contain only hidden steps. If
the thread is too short to scroll at all, a **Load earlier messages** row appears
above the feed. While the agent is working
without writing a reply, three animated dots stay at the end of the feed. They
appear as soon as a run starts and hide while the agent waits on you. Hidden steps
add their tokens, cost, tools, and turns so far below the dots, and the next
reply's footer takes those figures over.
Pending approvals stay visible at every level; **Agent's thinking**
follows **Activity**. The choice is saved on this device and syncs with
**Settings → Sync → Preferences**.

### Tool call details

Clara shows common tool calls in a readable form:

- **Commands** appear as colored code, with the output below and the exit code
  when the harness reports a failure.
- **File reads** show the path and the lines the agent read, with line numbers.
- **Edits and new files** appear as a diff, with the number of added and removed
  lines. Line numbers appear when the harness reports them. A write shows every
  line as added, even when it replaced an existing file.
- **Searches, web requests, skills, to-do lists, and sub-agents** show their
  main details as text or a checklist.

Long content scrolls inside the call, and a long diff ends with **Show all
lines**. Any other tool, including MCP tools, shows its input as JSON and its
output as text.

## Background animation

The start view's rain also falls, more faintly, behind a thread. It is on by
default; to turn it off everywhere on this device, open **Settings →
Appearance** and switch off **Use animated background**. Swipe through the
rain or click to pour more in the empty space beside the messages, below the last
one, or in a thread with no messages. Over messages it ignores the pointer, so
you can read, scroll, and select text as usual.

## Find in a thread

Press `Ctrl+F` on Windows or Linux, `Command+F` on a Mac, or press the
magnifier in the composer header. On a phone, the magnifier is in the thread
header. On wider screens the find bar floats just above the composer, whatever
the composer's height. On a phone it is a full-width strip at the top of the
conversation.

Type to highlight matches across the conversation. The bar shows the position,
such as **2 of 5**, with previous, next, and close buttons. Press Enter for the
next match or Shift+Enter for the previous one; both wrap at the ends. Escape or
the close button closes the bar and returns focus to where you were. Pressing
`Ctrl+F` or `Command+F` again while the bar is open refocuses the box and selects
the existing query.

Find is case-insensitive and matches the literal text you type. Markdown
punctuation is ignored, and formatting does not split a match. It searches
prompts and replies, code blocks, assistant error messages and hints, and, when
**Activity** is on, reasoning, tool details, and shell commands and output.
System notices, timestamps, sender, model, and tool headers, attachments, agent
badges, and content hidden at the current verbosity are not searched. Folded
messages and tool calls open automatically when a match lands in them.

Clara searches earlier messages while you wait without moving your place in the
conversation. Until older pages finish loading, the bar shows a partial count
such as **3 found…**, or **Searching earlier messages…** when nothing has matched
yet. Choosing a match from unloaded history loads the pages through it and
scrolls to it. If a history request fails, use **Retry**. The query never leaves
your device and is not sent to the hub.

Closing the bar clears highlights but remembers the query for the same thread, so
reopening Find selects it. Changing threads clears it, and opening a file closes
Find. Matches refresh as replies stream, history loads, or verbosity changes, and
your current match stays selected unless it disappears.

The shortcut works while the composer has focus, but it yields to open dialogs,
the terminal, and menus or other overlays, which keep their own shortcut
behavior. Outside an open conversation it does nothing, leaving your browser's
own Find.

## Star messages

Hover over any message and press the star in its menu. On a phone, open the
message's **⋯** menu and choose **Star message**. You can star your own messages,
replies, shell output, answers to questions, and system notices. A message you
just sent can be starred once the agent has received it. Starred messages keep a
small star beside their time, and pressing the star again removes it.

Only you add stars, and a forked thread starts without any. Stars are saved with
the thread and appear on your other devices.

To see only what you starred, open Find and press the star next to the search
box. It appears once the thread has a star. A filled star means only starred
messages are showing, whatever your **Verbosity** settings are, and Find searches
only those messages. Starred messages from earlier in the conversation load
automatically.

Press the star again to bring everything back. Clara takes you to the match you
had selected, or to where you were reading. Closing Find, sending a message,
opening a file, or changing threads also turns the filter off.

## Hear a reply aloud

With voice output turned on in the desktop app, an assistant reply with text
shows a speaker button in its hover bar, or under the message's **⋯** menu on a
narrow layout. Press it to hear the reply; press the stop button to stop. Starting
another reply stops the current one. Edited or regenerated replies are not
spoken automatically.

Turn on **Always speak response** in **Settings → Voice → Voice output** to
read new assistant replies in the open thread as they finish. Older replies,
replies still being written, and replies in other threads do not play. See
[Voice output](voice-output.md).

## Find in an open file

With a file open from the thread panel, press `Ctrl+F` or `Command+F`, or select
the magnifying-glass **Find in file** button in the viewer toolbar. The find bar
appears over the file, with the same controls as Find in a thread: a count such
as **2 of 5**, previous and next with wrap-around, Enter and Shift+Enter, and
Escape or close to dismiss it. Pressing the shortcut again refocuses and selects
the query.

Find searches the file's loaded text, ignoring case and matching literal text.
Closing the bar clears highlights but keeps the query for the same file;
opening another file clears it. A truncated file shows a note above the text and
searches only the part shown in the viewer.

## Answer an approval

When a tool needs permission, a panel appears above the thread with:

- **Allow once**
- **Always allow**
- **Reject**

When the agent reports it, the panel shows what **Always allow** covers. That can
be as narrow as one exact command, so a slightly different command asks again.
The button is missing when an answer cannot be remembered, such as when Claude
Code enters a worktree outside its own folder.

If more than one permission is waiting, the panel shows one at a time with a
position count and left and right arrows; an arrow appears only when there is a
permission on that side. Answering one advances to the next queued permission.
The chosen button shows a spinner and all three actions stay disabled until the
answer is sent.

The card header folds the panel while the request stays pending. **Agent's
thinking** expands the reasoning that led to the request.

## Approve everything with YOLO

Turn on **YOLO** in **Settings → Preferences** to let agents work without
stopping for permission. Clara approves every request from every harness on this
hub, even with no Clara window open, and a **YOLO** badge stays in the chat
header. You can also use `clara yolo on` or `/yolo` in the terminal client.

:::warning
Agents can run any command and edit any file they ask to, and a Claude Code plan
goes straight into work without your review.
:::

Questions still wait for you, and rules that deny a tool in the harness still
apply. Turning YOLO off brings the prompts back. If Clara cannot approve a
request, the usual panel appears.

## Answer a question

Agent questions appear as cards in the composer, centered with the messages
above while the band around them stays full width. Select the card, fill the
fields, and send. You can answer alone, add a message, or send a message and let
the form be answered with it. **Skip** cancels the selected form.

Answers appear in the thread as a **You** row with a **Questions** chip, not as
a message you typed. The row previews the count, such as **Answered 2 questions.**,
and expands to show the questions and answers.

## Steer, queue, or save

While a run is active:

- **Send** steers the current run.
- The send menu's **Send as queued** waits for the active run to settle.
- A prompt the agent has not accepted yet is dimmed and shows **Waiting for agent**
  or **Queued** where its time will appear. The label clears as soon as the agent
  accepts the prompt, before any reply. A saved draft shows **Draft**.
- Before the first reply, **Save as draft** stores the prompt without starting.
- For the first 30 seconds after you send the newest prompt, **Undo** appears
  after the time under that message. Choosing it cancels a queued send or rolls the
  conversation back and returns the text and files to the composer.

## Stop a run

While the agent is working, a subtle spinning circle sits beside the thread
title; hover over, focus, or press it to reveal the red stop button and stop the
run. The same spinner remains while the thread waits on sub-agents or background
work after its turn settles; a background-only wait has no stop action. When the
run, its sub-agents, and its background tasks are gone, a moon appears in its
place as an idle marker with no action. Escape
closes open menus and dialogs, but it does not interrupt a run.

While delegated sub-agents are working, a slim **Waiting on 1 subagent** bar (or
however many are running) sits above the conversation, on top of any permission
request. Select it to list the running sub-agents and open one. When the run
itself has settled, the stop button becomes **Stop all sub-agents**. It asks for
confirmation, then stops every running sub-agent in the thread, including
nested runs. Stopping the parent run first leaves this control available, so
the two actions stay separate.

## Finish or continue

- Type in the composer to continue the thread. Sending clears an archive
  automatically, so the thread leaves Archived without a separate reopen step.
- **Archive** in the right panel's thread actions archives the thread, including
  its sub-agent runs. On an archived thread that button becomes **Reopen**; a
  snoozed thread offers **Unsnooze**. Sending clears an archive or snooze without
  a separate reopen step.
- **Snooze** moves the thread to the Snoozed section.
- If the thread's folder was deleted, sending automatically moves it to a
  Project Location on the same harness and retries. If that fails, choose
  **Move location…** in the error message.

## Plan handoff

When a Plan run finishes, the send button's chevron menu offers **Start work**.
With an empty editor, Start work switches the thread to Act, begins, and logs
a **You** row with a **Confirmation** chip and the preview **Confirmed. Start
Work**. With a message in the editor, Start work sends that message to the
working agent as the first prompt; Send instead delivers it to the planner as an
adjustment. Start work is hidden while a question is waiting.

## Fork and forward

**Fork** at the bottom of the right panel forks the whole thread; an empty draft has no Fork button. Each user or assistant message
shows its fork and forward actions and the fold arrow in a bar at its
bottom-right corner while you hover it. If the message continues below the
composer, the bar waits just above the composer at the same right edge so you
can reach the actions without scrolling to the message's end; it returns to the
message's bottom as that bottom comes into view and stays with that message
when either scrolls away. The bar is in the same place whether the message is
collapsed or expanded. On a phone or tablet, tap the message to open the same
actions menu, or use its overflow button. Links, buttons, and selected
text keep their own tap behavior. **Select part** on a long reply lets you pick one
paragraph, list, single bullet or numbered item, code block, table, quote, or
heading section. **Expand** and **Reduce** in the bar above the thread grow or
shrink the selection one level at a time, and the bar then copies the slice, forwards it into a new thread, or adds it to the current
composer after any text already there. When more than one Project in the Space
is active, forwarding asks which Project to start the new thread in; with one
active Project it uses it automatically. Fork and forward stay available while the
thread is running, so you can branch or copy a message into another thread
without interrupting the current run.

## Browse files

The thread panel has four icon tabs: **Info**, **Related**, **Activity**, and **Files**. The
selected tab uses a primary-color tint, and unselected tabs are separated by
subtle dividers. Hover over an icon to see its name and shortcut. **Files** shows the
thread's directory and loads each directory as you expand it; the search box
finds a file anywhere below that directory. Selecting a file replaces the
conversation with a read-only view, and **Back to conversation** returns to the
live chat with your draft untouched. Markdown files (`.md` and `.markdown`)
and SVG images open as a rendered **Preview**; choose the **Source** icon in the
file controls at the top right to see their text. A Markdown file that starts
with YAML front matter shows it in a collapsed **Front matter** panel above the
body, with each key paired to its value, lists shown as bullets, and nested
objects indented; **Source** always shows the file exactly as written. Hover over
a control to see its name. Other text files open as source. In source, **Find in file** or
`Ctrl+F`/`Command+F` highlights matches in the loaded text with the same bar
controls as Find in a thread.

To point the agent at specific lines, click a line or its number in the source
and drag up or down. Hold Shift and drag again to add a separate group, or press
Escape to clear. **Send to composer** then offers:

- **As quote** adds the file name, the line numbers, and the full text of the
  lines.
- **As reference** adds only the file name and line numbers.

Either one returns you to the thread with the text at the end of your unsent
message.

While the thread is working in a linked worktree, **Files** shows that worktree,
the same copy **Git** reports on, and returns to the thread's directory when the
worktree is removed.

**Git** sits at the top of **Files**, above the file tree. Its summary shows
the branch and whether its work is already in the base branch, then the base,
commits behind, worktree, and remote. Hover or tap it for the full names and
remote URLs. When Git is closed, its header shows the branch state. It follows
the worktree a thread is working in and returns to the thread's directory when
that worktree is removed. OpenCode, Codex, Claude Code, Pi, and Antigravity
threads follow the worktree linked to the thread, even after returning to the
main checkout; Claude Code's own worktree tool and rig's worktree flow do that
linking for you.

When there are changes, Git shows a total bar of lines added and removed,
comparing the base branch with your working tree. It shows totals only; open
**Changes only** in **Files** to see the individual files. **Commits** sits
below the bar as a sub-accordion that starts collapsed, appears only when there
are commits since the base branch, shows its count, and scrolls past about ten
lines. It lists up to ten commits and expands one on selection. Files are
read-only: Clara opens text files up to a size limit, shows a note when a file
is truncated, and refuses binary files. Nothing is saved from the browser.

The **Files** section folds away from its header. The eye button there shows or
hides files and folders whose names start with a dot, in the list and in search,
and Clara remembers your choice. When the directory is under version control,
new files are green with an **A** and modified files are amber with an **M**.
Folders above a changed file are colored and carry a dot, so you can follow them
down to it.

### Review changes

To review a thread's work the way you would a pull request, choose **Changes
only** (the diff button) in the **Files** header. The list then shows only files that differ from
the base branch, including uncommitted, new, and deleted files, with the lines
added and removed in each. Deleted files are red with a **D**. The list button beside it switches
between folders and one flat list, and the search box finds a changed file.
Changed files whose names start with a dot always show here.

Opening a file from this list shows its diff, with a few lines around each
change. Select a **Show hidden lines** row to open that part, or **Expand all**
in the toolbar to see the whole file with its changes in place. **View file** opens the whole
file, and **Back to conversation** returns to the chat. Binary, empty, and very
large files are listed but have no diff to show. Clara remembers both buttons;
press **Changes only** again to see every file.

## The Related tab

**Related** comes after **Info** and holds collapsible **Artifacts**, **Links**,
**Cases**, and **Notes** sections in that order. Cases is described in
[Cases](cases.md).

### Notes

**Notes**, the last section on the **Related** tab, is a plain-text scratch pad
for the current thread. Type in the editor
and Clara saves after a short pause; moving focus away or switching tabs or
threads saves any pending edit right away, and the next thread gets a fresh
panel with its own note instead of adding to the previous one. The editor starts at one line and
grows with the note until it reaches the height of the side panel, then scrolls
inside itself. The section header shows when it is saving, how long ago it saved,
or that a save failed with **Retry**, and it folds the note away. Clearing the
editor saves an empty note.

Notes are only for you and aren't sent to the agent. To use one in a prompt, press
**Add to message** in the header: Clara puts the note, or just the text you have
selected, at the end of your unsent message so you can edit it before sending.
The copy button beside it copies the whole note.

Notes live in your hub, so every paired browser and the desktop app read the
same note for a thread, even while the harness is offline. If another device
saved first, Clara keeps your text and shows a preview of the other version:
choose **Use the other version** to take it, or **Keep mine** to replace it. Notes are plain text
only, remain on archived threads, and a forked thread starts with an empty note.

### Open files shared by the agent

Agents often save plans, reports, and screenshots outside your project. The
**Artifacts** section, first on the **Related** tab, lists those files
and project documents or media the agent links in its replies, newest first.

- Select a document or image to open it in Clara. Other files, such as PDFs,
  download.
- Open a file's **⋯** menu to copy its contents, image, or path, or to download
  it. Downloads save on the device running Clara, even when the file is on a
  remote harness. An image or document already shown in Clara saves directly
  from what it received; another file asks where to save it, or offers a final
  **Save** click when the browser cannot open a save dialog. Files over 5 MB
  offer only the path.

For files outside the project, Clara uses the full path mentioned by the agent. It does not keep a
copy, so a file that is deleted, such as one in a temporary folder, leaves the
list. Files a sub-agent made are in the sub-agent's own thread. If you do not see
the section, update the harness adapter.

### Links in the thread

**Links**, below **Artifacts** on the **Related** tab, collects the external web
links a thread has shown: links written in your messages or the agent's replies,
web addresses passed to tools, and HTTP link results. Local files, project
paths, code blocks, and files already listed under **Artifacts** stay out.
Repeated links appear once, newest first, with the link text and address; select
one to open it, or open its **⋯** menu to copy the address. The list follows the
loaded thread and updates while the agent works; it hides older links past the
newest 100 and marks the count with `+`.

## The Info tab

**Info** is the default tab. It holds collapsible accordions:
**Thread info** and **Usage**. They appear only on Info and scroll together. Every accordion collapses from its header and remembers
whether it was open or closed across threads and when the panel is closed and
reopened.

**Thread info** starts with the model and the harness it runs on, then shows
Context, Cost, Activity, and Details. Context shows the current and limit tokens,
the percentage used, and a progress bar. Cost shows the amount, total
tokens, and cache hit rate. Activity shows the active time, turns, and tool calls.
Hover or tap a section for more: the harness version, install method, and
connection; the model's max output; the token breakdown; or the average turn
time.

**Details** starts folded. Select Thread ID, Directory, Harness thread ID, or Parent ID
to copy it, or hover to see the value. It also shows when the thread was created
and updated. When Thread info itself is closed, its header shows the cost and context
percentage.

## The Activity tab

**Activity** holds the thread's actions. **Tool Calls** comes
first and lists the thread's commands and tool calls, each with its status,
duration, and description. Its header shows how many are running now, or
**idle** when none are. Select a call to open it in the conversation. Clara
turns on **Activity** verbosity if it is off. **Sub-agents** follows when the
thread has child runs, then **Plan**; Sub-agents and Plan are described below.

While a background task or sub-agent is still running for this thread, the
**Activity** icon pulses gently without changing color. It keeps pulsing whether
**Activity** is open or not, and stops when that work finishes. With reduced
motion the label and tooltip still say **tasks running**.

## Sub-agents

When an agent delegates work, the child runs appear in the **Sub-agents**
accordion on **Activity**, below **Tool Calls**. It is hidden
until a thread has one, and its header shows how many there are and how many are
running. The Sub-agents and Plan counts stay visible while collapsed, and Plan
also names the current step. With a plan open, the refresh icon in its header
asks the agent to update it. Each
row carries the same status mark as the sidebar. Select a row to open that run's transcript;
an arrow beside the child run's title returns to its parent thread. While child
runs are active, the **Waiting on subagents** bar above the conversation opens the
same list without the right panel. Once the parent has settled, the header's
**Stop all sub-agents** button stops every running run in the thread, including nested ones.

Claude Code sub-agents are read-only. You can open one, follow it live, and stop
it, but you reply in the parent thread. If one is working in the background and
needs an approval, open that sub-agent to answer it.

**Plan**, below **Sub-agents** on **Activity**, shows the to-do list the agent
keeps with its harness's own tool. Clara doesn't add one, so what you see
depends on the harness:

- **OpenCode** has a to-do tool, and Plan follows it.
- **Claude Code** gives some models a to-do tool and not others. Plan follows it
  when the model has one.
- **Pi** has none of its own. Plan can follow a to-do extension you install.
- **Antigravity** does not share a to-do list with Clara.

**Request Plan** appears only when the agent has a tool to answer with. An agent
without one leaves Plan empty.

## Status and usage

Each reply's footer shows its tokens and cost, including any hidden steps before
it. While the agent works on hidden steps, the same figures appear live below the
three dots. Whole-thread totals and context detail stay in the thread
panel. See
[Models and usage](models-and-usage.md) for reported and estimated costs.

## Related

- [The reply composer](composer.md)
- [Spaces and threads](spaces-and-threads.md)
- [Notifications](notifications.md)
