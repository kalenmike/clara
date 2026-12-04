---
title: The composer
description: Send prompts, commands, mentions, attachments, and queued messages.
sidebar_position: 6
---

# The composer

The composer is the panel at the bottom of every chat. It is always open and
carries the draft, commands, mentions, attachments, and any question or plan
waiting for you.

## Write and send

- Enter sends.
- Shift+Enter adds a line.
- On a touch device, Enter adds a line; tap Send.

## Three shapes

The composer has three shapes, controlled from the right side of its header:

- **Pinned** is the default. It docks at the bottom of the thread, spans the
  chat, and the thread ends at its top edge, so it never covers a message.
- **Collapse** folds the composer to its header. The leading chevron points down
  while the composer is open; click it again, or use the upward chevron, to
  restore the shape it had before.
- **Expand** fills the screen. Expand again to return to the pinned dock. The
  expand control always goes fullscreen, so using it from a collapsed composer
  opens fullscreen directly.

The same header carries the thread controls in grouped sections: the message
arrows, then **Verbosity** and the collapse-all button, then the pin or collapse
control and fullscreen. Thin dividers separate the groups. The arrows step
through messages; double-press to jump to the newest output or the top of the
loaded history. In fullscreen the message arrows, **Verbosity**, and the
collapse-all button are hidden, so the header keeps only the shape controls.

The composer changes shape with a quick, eased motion instead of a jump:
collapsing folds it down to its header while the thread takes the space back, and
Expand fades the fullscreen panel in from the edge. With reduced motion turned on
in your system settings, the shape changes immediately.

Drag the pinned composer's top edge to make it taller or shorter. With the
resize handle focused, use Up/Down or Home/End to change the height, or
double-click to toggle between the three-line minimum and the height you last
set. The height is remembered on this device; a reload starts pinned.

If you turn on **Auto-hide the composer** in **Settings → Preferences**, the
composer rests as its title bar. Point at the composer to expand it. Point at
the message history above it to collapse it again; moving into the sidebar or
header leaves the composer as it is. Typing or sending on its own does not hold
it open. An open menu or answer selector stays up while you point at it, even
when it extends past the composer. The collapse chevron becomes a pin: pin the
composer to keep it open, then unpin to return to auto-hide. A maximized composer
stays visible. Touch devices do not show the setting or use it.

## Tabs

The header is a tab strip with one tab per session. On a phone the tabs become a
selector: its trigger shows the selected session, and its menu lists every open
one. The session you are viewing cannot be closed.

Every tab carries the same status mark and colors as its sidebar row. A filled
mark means unread and a hollow ring means already seen:

- Running: green, pulsing.
- Waiting for an answer or approval: violet, pulsing.
- The last run failed: red.
- A finished plan is ready to review: blue.
- A reply is waiting for you: amber.
- Idle or snoozed: grey.

A tab's request badge counts waiting question forms and uses the same violet as
the waiting mark. A finished plan does not add a number; its blue status mark
already shows that it is ready to review. Question cards use the same violet as
the waiting mark.

- Leave a session while its composer still has text or attachments, and its tab
  stays so you can come back to the draft.
- Select another tab to edit that draft without leaving the chat you are reading.
- The arrow on a tab opens that session. On a phone, the go-to button beside the
  selector does the same.
- Close a tab to remove the shortcut. Its saved draft stays, so opening the
  session again restores the text. On a phone, the close button sits beside the
  selector when the selected tab is not the session on screen.
- Tabs and their text drafts survive a reload. Attachments are kept for the visit
  only.

## Keep the draft

Unsent text is stored per session in local storage. Attachments stay with the
open tab and are not kept across a reload.

## Commands and mentions

- Type `/` to open the command palette. Commands run when you send.
- Type `@` to mention a file, agent, skill, or reference. Mentions insert a path
  reference; they do not upload the file contents. Only agents that can run the
  session appear here; model-invoked subagents do not.
- The toolbar has no commands or files buttons; typing still opens the same
  palettes.

## Attach files

Use the paperclip, paste an image, or paste files from the clipboard. Attachments
appear as removable chips.

## Choose the model and agent

The bottom toolbar sets the model and agent for the session. The model dialog
includes a harness selector that shows which adapter owns the model. A new
thread stays editable there until its first message is sent or saved as a draft:
you can switch both the harness and model. After that the harness stays fixed and
later changes only switch the model. A live session stays on its harness. The
agent's gear menu lists the current model's variants when it has any. Attach is
on the left; the model, agent, **Skip** when needed, Send, and send-options
chevron are on the right. Model and harness changes apply to the session
immediately; agent and variant choices wait until you send. There is no **To**
row.

The agent control always stays visible. While a harness loads its agents the
menu shows a loading state; if the catalog cannot load or comes back empty, the
menu offers a retry. When a harness offers only model-invoked subagents (Claude
Code), the control lists them read-only under **Subagents** instead of offering
them as the main agent. A harness without selectable agents (Pi) opens an empty
menu with a refresh action.

Choosing an agent or a variant stages it for the next send; the agent control
shows a small dot until the choice is applied. Sending applies both choices
before the prompt, so cancelling an unsent message leaves the session's agent and
variant unchanged. Tab and `Ctrl+.` stage the next agent, and `Ctrl+T` stages the
next variant. The section is hidden when the model has no variants.

The status bar's agent name is the immediate shortcut: it opens the primary
agents for the session, without subagents or variants, and applying one takes
effect at once. Models hidden in **Settings → Models** do not appear.

## Save, queue, finish, or steer

The send button's chevron menu holds everything that is not the primary send:

- **Start work** when a plan is ready hands the plan to the working agent. A
  message in the editor becomes the first Build prompt.
- **Save as draft** before the first reply stores the prompt without starting.
- **Send as queued** while the agent works waits for the current run to settle.
- **Done** archives an idle session and returns to the project's start view.
- **Delete empty draft** removes an empty draft.
- **Reopen** brings an archived or snoozed session back without sending a
  message; sending already clears the archive.
- **Steer** is the normal send while a run is active.

## Answer requests in the composer

A session tab shows a badge when a question form or a finished plan is waiting.
Select the tab to see those question cards stacked above the editor.

- A question card can be answered alone, with a message, or skipped.
- A tall question form scrolls with the composer. Scroll down to reach the
  message box and type a custom message or a plan adjustment. At its minimum
  height the composer shows one scrollbar only when the form and editor actually
  overflow.
- A finished plan offers **Start work** in the send menu. A typed message
  becomes an adjustment when you press Send, or the first Build prompt when you
  choose Start work.

## Work across sessions

Each tab keeps its own draft. The composer follows the session you open, and a
tab you leave behind keeps its text and attachments until you send or clear it.
Selecting a tab only changes what the composer is editing; use the tab's arrow to
open that session in the chat.

## Related

- [Chat and approvals](chat.md)
- [Models and usage](models-and-usage.md)
- [Shortcuts](shortcuts.md)
