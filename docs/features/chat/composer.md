# Composer

## Summary

The composer is the always-open panel at the bottom of a thread. It has pinned,
maximized, and minimized shapes, a tab strip of drafts with live status marks, and
holds prompts, commands, mentions, attachments, models, staged choices, and forms.

## User flow

1. Open a thread. The composer is docked at the bottom of the thread with a tab
   for the current thread. Drag its top edge or use the arrow keys on the handle
   to change its height; double-click toggles the minimum and last set height.
2. Type a prompt and press Enter to steer the active run, or Shift+Enter for a
   new line. Type `/` or `@` at the end of the text for the command or mention
   palette, a dialog in the center of the screen with its own search field. Enter,
   Tab, or a click inserts the item. The toolbar has no commands or files buttons. Attach with the paperclip or paste,
   or dictate with [voice input](../voice-input.md).
3. Open the send menu for **Start work**, **Save as draft**, or **Send as
   queued**. Start work switches the thread to Act and hands the plan to the
   working agent, Save as draft keeps a first message without starting, and a
   queued send waits behind an active run.
4. Move to another thread. The composer follows the thread on screen; the
   previous thread keeps its tab when it still has text or attachments.
5. Select another tab to edit its draft without leaving the chat, read its status
   mark, open that thread, or close the tab while keeping the local draft.
6. Expand the composer to fill the screen, and use the same control to return to
   the dock. On desktop the composer is always visible. On the mobile layout a
   chevron also collapses it to the tab strip and restores the last expanded
   shape; Expand goes fullscreen from there, and selecting a tab restores the
   composer before focusing the editor.
7. When a question form waits, select its card above the editor. Send answers it
   with an optional message; Skip sits left of the send controls. A finished plan replaces the
   card with Start work in the send menu. Question cards and edit/rollback notices sit centred in the transcript column while their bands span the composer. See [approvals.md](approvals.md).

## Core business rules

1. The composer has three shapes. **Pinned** docks at the bottom of the thread
   and resizes from a three-line minimum to 720px. **Maximized** is fullscreen
   with no margin or radius. **Minimized** shows only the tab strip and controls
   and exists only on the mobile layout, below 768px. There a chevron collapses
   an expanded composer and restores the last expanded shape. Desktop has no
   collapse control, and widening a collapsed composer past the breakpoint
   restores it. Expand only toggles fullscreen and the pinned dock. The strip
   groups the transcript's step arrows, the thread's Verbosity and
   collapse-all controls, and the shape controls behind thin dividers. Fullscreen hides
   the thread controls. Height persists, but the shape resets to pinned on
   reload and reduced-motion users get the change without animation.
2. The thread on screen always has a highlighted tab and cannot close it, so the
   strip is never empty. Leaving a thread keeps its tab only with unsent text or
   attachments, and tabs persist across reloads while their local text draft
   exists. A closed tab keeps its draft, because closing is a navigation shortcut
   rather than a delete. Selecting a tab changes the composer's target without
   moving the chat; a send from another tab targets and removes that tab.
3. Every tab carries its sidebar status mark — snoozed, waiting, running, failed,
   plan ready, finished, or idle — so another thread's state is visible without
   opening it. A waiting question form adds a violet request badge with its
   count; a ready plan shows only its blue status mark, with no number. See [threads](../threads/index.md) for the shared precedence.
4. The send chevron holds only the actions that are not the primary Send and
   affect what the prompt does. Start work appears while a plan waits and no
   question form is pending; it switches the thread to Act, and a typed message
   becomes the first Act prompt. Save as draft appears before the first reply,
   Send as queued waits behind a run, and plain Send stays whole when no other
   send action applies. Thread Delete, Archive, and Reopen live in the right
   panel's thread actions; sending unarchives.
5. Unsent text is stored per thread or local draft in local storage; attachments and staged mode, agent, and model choices stay with the open tab. A new thread stays local until its first send, command, queued send, or explicit Save as draft creates the hub thread. Attach is left; on the right, one outlined control joins the model button and Plan/Act pill (icon-only on phones beside Skip),
   then Skip, voice input, Send, and send options. The model button names the model and any
   non-default variant, with a dot while choices are staged. Its modal holds models, variants, modes or agents, and read-only subagents. The
   pill stages the opposite Plan/Act choice; its mode icons mute read-only Plan and tint Act and custom modes. Mode, agent,
   and model choices wait for the next send, which applies them in order; Start
   work applies the model but switches Plan to Act. Tab inside the message box
   stages the next Plan/Act choice, `ctrl+t` the next variant, and there is
   no To row. With only settings staged, Send and Enter
   apply them alone: no prompt, no run, and no inbox advance. A failed send keeps text, attachments, and any choice
   that could not be applied; a missing model shows **Set Model** in red. If the
   thread folder was deleted, a directory-bound action moves the thread to a
   Project Location on the same harness and retries once; if that move
   fails, the error offers **Move location…**.

## Edge cases

- **Empty or whitespace-only prompt** — Send, Save as draft, and Send as queued
  are disabled, except that Send applies a staged mode that differs from the
  thread's, even without a model or while a question waits.
- **Typing through a palette** — the search field edits the text after the
  trigger, so a space closes the palette and typing continues in the editor.
  Escape or an outside click also keeps the text and does not reopen for that
  token; Backspace on an empty search removes the trigger.
- **Restored text ending in a token** — a palette opens only when its trigger is
  typed, never from a restored draft, a tab switch, or a handoff.
- **Thread unavailable** — unsent text always stays editable and copyable. A failed
  background refresh changes nothing while the thread is cached; a thread that
  never loaded only blocks sending.
- **Mobile Enter** — touch keyboards have no Shift key, so Enter inserts a new
  line and Send submits.
- **Tab strip overflow** — desktop tabs scroll and truncate; a phone uses a
  selector. The step, go-to, close, and shape controls stay right.
- **Tall question forms** — cards and the editor share one scroll region; it
  shows a scrollbar only when they actually overflow, including during a shape
  change.
- **Closing tabs** — the current thread's tab has no close control; closing a
  selected tab returns the composer to the thread on screen.
- **Attachments** — an attachment-only tab is kept for the visit but not restored after a reload. Inline files are sent as content, never as a path:
  Claude Code takes PNG, JPEG, GIF, WebP, PDF, and text; Pi and Codex take those images and text. They reject other inline files, and the failed send keeps the draft.
- **Switching tabs with staged choices** — form answers reset with the mounted
  composer; staged choices stay with their tab, but closing the tab or leaving it
  without input drops them. A staged model carries its variant.
- **Deleted thread** — a restored tab whose thread no longer loads shows the
  untitled fallback and can be closed unless it is the current thread.
- **Editing with an unsent draft** — opening a message for edit asks first.
- **Rollback after reload** — a staged rollback shows its own banner.

## Out of scope

- Drag-and-drop attachment zones
- Reordering, splitting, or dragging tabs
- Scheduling a send for a date or time
- Email-style To/Cc/Bcc recipients
- Rich text, signatures, or quoted replies
- Shell mode (`!`) or prompt history navigation
- Creating or editing command templates in Clara

## Known gaps

- Only text drafts survive a reload; attachments and form answers last for the visit.
- Saved drafts cannot be edited or cancelled from Clara yet; start the draft or
  delete the thread.
- Mentions insert a path string rather than attaching the referenced file.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Components: `composer-panel.tsx`, `composer-tab-strip.tsx`, `composer.tsx`,
  `composer-palette-dialog.tsx`, `composer-request-list.tsx`, `model-picker.tsx`, `model-settings-dialog.tsx`, `mode-pill.tsx`
- Layout and tabs: `composer-layout.ts` owns the shapes; `composer-tabs.ts` owns tabs; `composer-staging.ts` owns staged mode, agent, and model
- Palettes: `composer-palette.ts` owns token parsing, text edits, filtering, and grouping
- Tab status: `use-composer-tab-status.ts` reads run, mailbox, and requests
- State: `composer-provider.tsx` owns layout, tabs, drafts, staging, handoff, and focus
- Send rules: `composer-requests.ts` owns `composerCanSend` and `composerSettingsOnly`
- Actions: `src/features/chat/composer-actions.ts` decides send-menu items; send is `client.thread.prompt({ ..., delivery: 'steer' })`, queue uses `delivery: 'queue'`, and Save as draft uses `resume: false`
- Location recovery: `src/features/chat/location-recovery.ts` moves a thread after `LocationNotFoundError` and retries once
- Edit state: `ComposerProvider` keeps one edit per thread; send retracts first
- Local drafts: `src/features/threads/local-drafts.ts` stores metadata in `clara.localDrafts.v1` and text in `clara.draft.<draftID>`; the hub thread is created on first action by `useLocalDraftMaterializer`.
- Storage: `clara.draft.<threadID>`, `clara.composerTabs`, `clara.composerHeight`, `clara.composerHeightCustom`
- Related: [chat](index.md), [approvals](approvals.md), [connection](../connection.md)

</details>
