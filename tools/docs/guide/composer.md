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

## Shapes

The composer is always visible on desktop, either docked or fullscreen. On a
phone you can also collapse it. The shapes are controlled from the right side of
its header:

- **Pinned** is the default. It docks at the bottom of the thread, spans the
  chat, and the thread ends at its top edge, so it never covers a message.
- **Collapse**, on a phone or a narrow window, folds the composer to its header.
  The chevron points down while the composer is open; click it again, or use the
  upward chevron, to restore the shape it had before.
- **Expand** fills the screen. Expand again to return to the pinned dock. The
  expand control always goes fullscreen, so using it from a collapsed composer
  opens fullscreen directly.

The same header carries the thread controls in grouped sections: the message
arrows, then **Verbosity**, the background animation icon, and the collapse-all
button, then the shape controls. On phones the animation is in the **Verbosity**
menu.
Thin dividers separate the groups. The arrows step through messages;
double-press to jump to the newest output or the top of the loaded history. In
fullscreen the message arrows and thread controls are
hidden, so the header keeps only the shape controls.

The composer changes shape with a quick, eased motion instead of a jump:
collapsing folds it down to its header while the thread takes the space back, and
Expand fades the fullscreen panel in from the edge. With reduced motion turned on
in your system settings, the shape changes immediately.

Drag the pinned composer's top edge to make it taller or shorter. With the
resize handle focused, use Up/Down or Home/End to change the height, or
double-click to toggle between the three-line minimum and the height you last
set. The height is remembered on this device; a reload starts pinned.

## Tabs

The header is a tab strip with one tab per thread. On a phone the tabs become a
selector: its trigger shows the selected thread, and its menu lists every open
one. The thread you are viewing cannot be closed.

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

- Leave a thread while its composer still has text or attachments, and its tab
  stays so you can come back to the draft.
- Select another tab to edit that draft without leaving the chat you are reading.
- The arrow on a tab opens that thread. On a phone, the go-to button beside the
  selector does the same.
- Close a tab to remove the shortcut. Its saved draft stays, so opening the
  thread again restores the text. On a phone, the close button sits beside the
  selector when the selected tab is not the thread on screen.
- Tabs and their text drafts survive a reload. Attachments are kept for the visit
  only.

## Keep the draft

Unsent text is stored per thread in local storage. Attachments stay with the
open tab and are not kept across a reload.

You can always edit and copy unsent text, even when Clara cannot reach the
thread. If the thread never loaded, only sending waits until it is available.

## Commands and mentions

- Type `/` to open the command palette in the center of the screen. Commands run
  when you send.
- Type `@` to mention a file, agent, skill, or reference. Mentions insert a path
  reference; they do not upload the file contents. Only agents that can run the
  thread appear here; model-invoked subagents do not.
- Keep typing to search, then press Enter or Tab, or select an item, to insert it.
- Press Space or Escape to close the palette and keep what you typed.

## Attach files

Use the paperclip, paste an image, or paste files from the clipboard. Attachments
appear as removable chips.

## Dictate with voice input

Voice input is off until you turn it on in **Settings → Preferences → Voice
input**. A microphone button then appears just left of Send:

- **Hold** it while you talk, then let go.
- **Tap** it to start, talk, and tap again to finish.

Your words are added to the end of the message so you can edit them. They are
never sent for you, and Send waits until listening ends. In a browser,
listening also ends by itself after a silence.

In a browser, voice input uses the browser's built-in speech recognition. In the
desktop app it uses a dictation app on your computer: today that is
[Hex](desktop.md#dictate-with-hex) on Linux.

## Choose the model and mode

The bottom toolbar sets the model and mode for the thread. The model dialog
includes a harness selector that shows which adapter owns the model. A new
thread stays editable there until its first message is sent or saved as a draft:
you can switch both the harness and model. After that the harness stays fixed and
later changes only switch the model. A live thread stays on its harness. The
icon-only settings gear opens the harness's own choices: modes and agents for
OpenCode, permission modes for Claude Code, and model variants or read-only
subagents where the harness has them. The **Plan/Act** pill beside the gear mutes
read-only Plan, tints Act and custom mode icons, and stages the opposite mode for
the next send. Attach is on the left. On the right, the
model, settings gear, and Plan/Act pill sit together as the settings group, and a
thin divider separates them from **Skip** when needed, Send, and the send-options
chevron. Model and harness changes apply to the thread immediately; mode, agent,
and variant choices wait until you send. There is no **To** row.

The settings gear always stays visible. While a harness loads its choices the
menu shows a loading state; if the catalog cannot load or comes back empty, the
menu offers a retry. OpenCode lists its primary agents as modes, with **Build
(Act)** marking its normal write agent. Claude Code lists its permission modes,
including Plan, Act (Claude's Auto mode by default), Default, and Accept Edits. Model-invoked subagents stay
read-only under **Subagents**. Pi has no Plan mode or selectable agent, so it
always runs Act.

Choosing a mode, agent, or variant stages it for the next send; the gear shows a
small dot until the choice is applied. Sending applies the choices before the
prompt, so cancelling an unsent message leaves the thread unchanged. Tab stages
the next Plan/Act choice inside the message box, and `Ctrl+T` stages the next
variant. The variant section is hidden when the model has no variants.

To change only the mode, stage it and send with the message box empty. The thread
switches without a message or a new run, even while the agent is working or a
question is waiting. When the harness cannot enforce Plan, the pill is dimmed and stays on **Act**; its tooltip
explains why. Models hidden in **Settings → Models** do not appear.

## Save, queue, finish, or steer

The send button's chevron menu holds everything that is not the primary send:

- **Start work** when a plan is ready switches the thread to Act and hands the
  plan to the working agent. A message in the editor becomes the first Act prompt.
- **Save as draft** before the first reply stores the prompt without starting.
- **Send as queued** while the agent works waits for the current run to settle.
- **Done** archives an idle thread and returns to the Space's start view.
- **Delete empty draft** removes an empty draft.
- **Reopen** brings an archived or snoozed thread back without sending a
  message; sending already clears the archive.
- **Steer** is the normal send while a run is active.

## Answer requests in the composer

A thread tab shows a badge when a question form or a finished plan is waiting.
Select the tab to see those question cards stacked above the editor.

- A question card can be answered alone, with a message, or skipped.
- A tall question form scrolls with the composer. Scroll down to reach the
  message box and type a custom message or a plan adjustment. At its minimum
  height the composer shows one scrollbar only when the form and editor actually
  overflow.
- A finished plan offers **Start work** in the send menu. A typed message
  becomes an adjustment when you press Send, or the first Build prompt when you
  choose Start work.

## Work across threads

Each tab keeps its own draft. The composer follows the thread you open, and a
tab you leave behind keeps its text and attachments until you send or clear it.
Selecting a tab only changes what the composer is editing; use the tab's arrow to
open that thread in the chat.

## Related

- [Chat and approvals](chat.md)
- [Models and usage](models-and-usage.md)
- [Shortcuts](shortcuts.md)
