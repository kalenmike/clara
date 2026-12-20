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
   new line. Type `/` and `@` for the command and mention palettes; the toolbar
   no longer has commands or files buttons. Attach with the paperclip or paste.
3. Open the send menu for **Start work**, **Done**, **Save as draft**, **Send as
   queued**, **Delete empty draft**, or **Reopen**. Start work switches the thread to Act and hands the plan to the
   working agent, Done archives an idle thread, Save as draft keeps a first
   message without starting, and a queued send waits behind an active run.
4. Move to another thread. The composer follows the thread on screen; the
   previous thread keeps its tab when it still has text or attachments.
5. Select another tab to edit its draft without leaving the chat, read its status
   mark, open that thread, or close the tab while keeping the local draft.
6. Expand the composer to fill the screen, or collapse it to the tab strip with
   the leading chevron. The chevron restores the last expanded shape, while
   Expand always goes fullscreen, including from a collapsed composer. Selecting
   a tab while minimized restores the composer before focusing the editor.
7. With **Auto-hide the composer** on, the dock rests as its title bar. Pointing
   at the composer expands it; pointing at the message history collapses it.
   Moving to the sidebar or header leaves it as is; the chevron becomes a pin.
8. When a question form waits, select its card above the editor. Send answers it
   with an optional message; Skip sits beside Send. A finished plan replaces the
   card with Start work in the send menu. See [approvals.md](approvals.md).

## Core business rules

1. The composer has three shapes. **Pinned** docks at the bottom of the thread
   and resizes from a three-line minimum to 720px. **Maximized** is fullscreen
   with no margin or radius. **Minimized** shows only the tab strip and controls.
   The leading chevron collapses an expanded composer and restores the last
   expanded shape; expand only toggles fullscreen and the pinned dock. The strip
   groups the transcript's step arrows, the thread's Verbosity and collapse-all
   controls, and the pin/expand controls behind thin dividers. Fullscreen hides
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
4. The send chevron holds every action that is not the primary Send. Start work
   appears while a plan waits and no question form is pending; it switches the
   thread to Act, and a typed message becomes the first Act prompt. Done archives
   an idle, non-archived, non-snoozed thread without renaming. Delete removes an
   empty draft, Reopen clears archive or snooze, Save as draft appears before the
   first reply, Send as queued waits behind a run, and sending unarchives.
5. Unsent text is stored per thread in local storage; attachments and staged
   mode, agent, and variant choices stay with the open tab. Attach is left; the
   toolbar groups the model, icon-only gear, and ghost Plan/Act pill, then a
   divider before Skip, Send, and send options. The gear opens the harness-specific
   mode and agent list, the current model's variants, and read-only subagents. The
   pill stages the opposite Plan/Act choice; its mode icons mute read-only Plan and tint Act and custom modes. Mode, agent,
   and variant choices wait for the next send, which applies them in order; Start
   work applies the variant but switches Plan to Act. Tab inside the message box
   stages the next Plan/Act choice, `ctrl+t` the next variant, the status bar's
   Plan/Act control switches immediately and drops the staged mode, and there is
   no To row. A failed send keeps text, attachments, and any choice
   that could not be applied; a missing model shows **Set Model** in red. If the
   thread folder was deleted, a directory-bound action moves the thread to a
   Project Location on the same harness and retries once; if none matches, the
   failure points to **Move location…** in the thread menu.
6. **Auto-hide the composer** is a device-local preference. With it on, entering
   the composer opens the dock and entering the message history closes it; moving
   into the sidebar, header, or anywhere else leaves its shape unchanged. A select
   or menu opened from it holds it open until the popup closes; keyboard focus and
   a send never do. The chevron becomes a pin toggle; a pinned composer stays open
   across reloads until the pin is turned off, while turning auto-hide off clears
   the pin. A maximized composer never auto-hides, and touch-first devices ignore
   it.

## Edge cases

- **Empty or whitespace-only prompt** — Send, Save as draft, and Send as queued
  are disabled; Done, Delete, and Reopen stay available where they apply.
- **Mobile Enter** — touch keyboards have no Shift key, so Enter inserts a new
  line and Send submits.
- **Tab strip overflow** — desktop tabs scroll and truncate; a phone uses a
  selector. The step, go-to, close, pin or collapse, and expand controls stay right.
- **Tall question forms** — cards and the editor share one scroll region; it
  shows a scrollbar only when they actually overflow, including during a shape
  change.
- **Closing tabs** — the current thread's tab has no close control; closing a
  selected tab returns the composer to the thread on screen.
- **Attachments only** — an attachment-only tab is kept during the visit but not
  restored after a reload because attachments are not persisted.
- **Switching tabs with staged choices** — form answers reset with the mounted
  composer; staged choices stay with their tab, but closing the tab or leaving it
  without input drops them. A model switch drops its variant; an immediate
  status-bar switch drops the staged mode.
- **Auto-hide while typing or choosing** — the draft and form answers are kept;
  pointing at the composer again restores the last expanded shape.
- **Auto-hide on a touch device** — the Preferences switch is hidden and a stored
  auto-hide choice is ignored because there is no hover.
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
- Shell mode (`!`), voice input, or prompt history navigation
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
  `composer-request-list.tsx`, `model-picker.tsx`, `agent-picker.tsx`, `mode-pill.tsx`,
  `mode-quick-switch.tsx`
- Layout and tabs: `composer-layout.ts` owns the shapes; `composer-tabs.ts` owns tabs; `composer-staging.ts` owns staged mode, agent, and variant matching
- Auto-hide: `composer-auto-hide.ts` stores the choice and pin; `use-composer-menu-open.ts` detects an open popup
- Tab status: `use-composer-tab-status.ts` reads run, mailbox, and requests
- State: `composer-provider.tsx` owns layout, tabs, drafts, staging, handoff, and focus
- Actions: `src/features/chat/composer-actions.ts` decides send-menu items; send is `client.thread.prompt({ ..., delivery: 'steer' })`, queue uses `delivery: 'queue'`, and Save as draft uses `resume: false`
- Location recovery: `src/features/chat/location-recovery.ts` moves a thread after `LocationNotFoundError` and retries once
- Edit state: `ComposerProvider` keeps one edit per thread; send retracts first
- Storage: `clara.draft.<threadID>`, `clara.composerTabs`, `clara.composerHeight`, `clara.composerHeightCustom`, `clara.composerAutoHide`, `clara.composerPinned`
- Related: [chat](index.md), [approvals](approvals.md), [connection](../connection.md)

</details>
