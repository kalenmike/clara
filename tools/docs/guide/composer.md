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
arrows, then **Verbosity** and the collapse-all button, then the shape controls.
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

The header is a tab strip with one tab per thread. The selected tab has a
primary-color tint, and unselected tabs are separated by subtle dividers. On a
phone the tabs become a selector: its trigger shows the selected thread, and its
menu lists every open one. The thread you are viewing cannot be closed.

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

Unsent text is stored per thread or local draft in local storage. New threads
stay local until the first send, queued send, command, or **Save as draft**
creates the hub thread. Attachments stay with the open tab and are not kept
across a reload.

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
appear as removable chips. Hover or focus an image attachment in the composer
or message history to preview it. If a clipboard paste contains both text and
files, the text is pasted and the files are attached. In the desktop app,
screenshots copied from tools such as Flameshot attach the same way.

Claude Code reads PNG, JPEG, GIF, and WebP images, PDFs, and text files. Pi and
Codex read those images and text files. If the harness cannot read an attachment,
the send fails and your draft stays in the composer. The selected model must also
support images.

## Dictate with voice input

Voice input is off until you turn it on in **Settings → Voice → Voice
input**. A microphone button then appears just left of Send:

- **Hold** it while you talk, then let go to send.
- **Tap** it to start, talk, and tap again to keep the words in the message.

You can also hold `Ctrl+Shift+Space` (`Command+Shift+Space` on a Mac) while
typing in an open thread, and release it to send. Tap that shortcut to start, then
tap it again to keep the words in the message. The shortcut does not run while a
dialog, menu, editor, or terminal has focus.

A hold sends the whole message when the final words arrive, including text and
attachments that were already in the composer. If you are editing an earlier
message, answering a waiting question, or dictating a slash command, the words
stay in the composer instead. Send waits until listening ends. In a browser,
listening also ends by itself after a silence.

In a browser, voice input uses the browser's built-in speech recognition. In the
desktop app it uses a dictation app on your computer: today that is
[Hex](desktop.md#dictate-with-hex) on Linux. With [wake word](wake-word.md)
turned on in Clara Desktop, saying the wake phrase starts the same voice-input
session in the active composer. Blab monitors that wake-started speech and ends
dictation on silence, after which wake listening resumes once dictation is idle.
You can still use the microphone button or stop control to finish early.
Using the microphone button manually keeps the normal pause/resume wake
behavior without speech monitoring; a tap stays in the draft while a hold sends.
If you turn on
**Send automatically after wake dictation**, natural silence sends only a fresh
draft containing just the new words; existing text, attachments, edits, or a
waiting question leave the draft for you to send.

## Choose the model and mode

The bottom toolbar sets the model and mode for the thread. The model button opens
one window with the models on one side and their settings on the other. Nothing
changes until your next send: **Done** keeps your choices, **Cancel** or Esc
drops them.

**Harness.** Until a new thread's first message is sent or saved as a draft, you
can switch its harness. Each harness on that device is an icon, and the combined
icon lists every model at once. A dimmed icon is a harness that is offline or not
responding: point at it or tap it to see why. A harness that is not on the device
is not shown. Pick one of its models, then its settings, before choosing
**Done**. After the first message the harness is fixed, so only its name appears,
with a lock.

**Favorites.** Point at or focus a model row and use its star to add or remove
it. Favorites belong to the hub, so every browser paired to it sees the same
list. The star tab lists each favorite once, even when the same model is
available through several adapters. Only favorites you can use here appear: a
thread with a fixed harness leaves out models from other harnesses and models
that are offline or hidden. Unstarring a model in this tab removes it without
removing the model from its normal harness tab.

**Search.** Type in the search field to filter the current tab from the first
character. Each word matches the beginning of a word in the model name,
provider, model ID, harness, or device name, so `claude son` finds Claude Sonnet
without matching unrelated models whose letters happen to appear in order.

**Settings.** These belong to the model you picked: its variants, and the
harness's own modes. OpenCode lists its primary agents, with **Build (Act)**
marking its normal write agent. Claude Code lists Plan, Act (Claude's Auto mode
by default), Default, and Accept Edits. Subagents are listed for reference; the
model invokes them. Antigravity lists Plan, Act (its Auto mode), Default, and
Accept Edits. Pi has no Plan mode or selectable agent, so it always runs
Act. If the choices cannot load, the window offers a retry. For a harness you
have not used in the Space yet, only Plan and Act are listed.

The model button shows the model and variant your next send will use, and a small
dot until they are applied. Sending applies them before the prompt. The
**Plan/Act** pill beside the model shows the mode and stages the opposite one.
Tab does the same inside the message box, and `Ctrl+T` stages the next variant.

To change only the model or mode, choose it and send with the message box empty.
The thread switches without a message or a new run, even while the agent is working or a
question is waiting. When the harness cannot enforce Plan, the pill is dimmed and stays on **Act**; its tooltip
explains why. Models hidden in **Settings → Models** do not appear.

## Save, queue, or start work

The send button stays a whole **Send** when no other send action applies; when
one does, its chevron menu offers:

- **Start work** when a plan is ready switches the thread to Act and hands the
  plan to the working agent. A message in the editor becomes the first Act prompt.
- **Save as draft** before the first reply stores the prompt without starting.
- **Send as queued** while the agent works waits for the current run to settle.
- **Steer** is the normal send while a run is active.

Archive, reopen, or delete a thread from the right panel's thread actions.
Sending already clears an archive.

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
