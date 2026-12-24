---
title: Thread lifecycle
description: Create, close, snooze, reopen, and delete threads.
sidebar_position: 2
---

# Thread lifecycle

## Summary

A thread moves through the browser from a new draft to running work and then to
a closed state. This page covers the actions that move it: New thread and its
Project and Location choice, empty-draft cleanup, Done, snooze, archive, reopen,
delete, and bulk actions from the right-click menu. The mailbox sections are defined in
[index.md](index.md).

## User flow

1. **New thread** creates a thread in the selected Space's Project, or opens
   the Space's existing empty untitled draft. With several unique Project
   directories the button opens a menu; otherwise it uses the last directory.
2. A directory with more than one active harness uses the harness from its newest thread, then the Space's remembered Location in that directory. It asks for a harness and model only when neither is usable, and an unsent, unsaved draft can switch harnesses without losing its content; sending or saving the first message fixes the harness.
3. The new empty thread appears in Drafts with its composer focused, ready for
   a first prompt.
4. Sending the first prompt moves the thread to Outbox as soon as the harness
   accepts it.
5. **Done** in the composer's send menu archives the thread without renaming it
   and returns to the Space's start view. An empty draft offers **Delete empty
   draft** instead.
6. Snooze postpones a thread until it is reopened or engaged. Sending a reply,
   starting work, saving a draft, or answering a request also unarchives it, and
   an archived or snoozed thread still offers **Reopen** in the send menu.
7. A normal click selects and opens a thread. Shift-click or Shift+Enter extends
   the selection from the anchor.
8. In Clara Desktop, right-click a selection to snooze, archive, or delete it
   after one confirmation. Delete or Backspace opens the same confirmation.
9. Leaving an untitled draft with nothing in it discards the empty thread; the check re-reads the thread and composer after the view leaves, so a slow load or quick switch does not leave the row behind.

## Core business rules

1. New thread rows are unique linked directories, not one per harness. Each
   row shows the Location label or folder name, a VCS chip when a harness
   reports one, and the machine host; hovering reveals the directory's harness
   marks with offline ones dimmed and the full path. A directory with one usable
   harness creates immediately; with more than one, Clara uses the newest
   thread's harness, then the remembered Location, or opens the picker when
   neither is usable. A row needs one online linked Location.
2. A new thread inherits the most recent model on the chosen harness, unless a picker chose one; a harness without a recent thread uses its default, and hidden models are never inherited. An unsent draft may switch harness and model; sending or saving fixes the harness while later model switches stay available. Its mode follows **Default mode**; a Plan or Act choice is staged for an empty draft and applied with its first send.
3. New thread reuses an existing empty untitled draft in the Space instead of adding another and removes the extra confirmed-empty drafts. Leaving an untitled thread with no user or assistant message, no composer text or attachments, no saved draft, and no waiting request removes it; the check re-reads the fresh thread, run state, messages, inbox, and forms after the view leaves, and the list sweep retries a failed check. Titled, running, archived, and snoozed threads are kept, and selection or an idle note does not count as content. Old untitled empty threads are swept from the list when the chat view is closed.
4. **Done** sets the archived flag without changing the title and is hidden while
   the agent runs and on snoozed threads. **Delete empty draft** removes a
   non-archived draft immediately. Archive state comes only from the server's
   `archived` timestamp and `metadata.snoozed` and covers the sub-agent tree. Done and every single-thread archive show the result before the hub answers; Done also moves on at once. If the hub cannot archive the thread, it returns to its section with one toast, and the typed draft is kept. Sending and Reopen wait until the archive settles.
5. Snoozed threads leave Inbox, Outbox, and Drafts. Sending a reply, starting
   work, requesting a plan, running a command, saving a draft, or answering a
   permission or question clears the snooze marker. The same actions clear an
   archive marker first, so an archived thread that resumes work returns to
   Inbox or Outbox. Snoozed threads do not trigger desktop notifications or
   inbox sounds.
6. **Reopen** clears the archived flag and any snooze metadata without changing
   the title, and restores its sub-agent tree. It works while idle and adds no
   new turn; the right panel's thread actions offer it on an archived thread regardless of state.
7. A normal click opens a thread and makes its row the anchor. Shift-click or
   Shift+Enter selects the inclusive rendered range from the anchor in section
   order (Inbox, Drafts, Outbox, Snoozed, Archived); collapsed sections contribute
   no rows. A Space change, search change, or successful action clears the
   selection, and a refresh prunes IDs that disappeared. No selection card shows.
8. In Clara Desktop, right-clicking one row keeps the single-row menu. With more
   than one row selected, the menu becomes plural: **Snooze N**, **Archive N**,
   and **Delete N**. Right-clicking outside the selection resets it to that row.
   Every bulk action opens a confirmation and applies to the snapshotted rows.
   Confirming an archive closes it, clears the selection, and shows the rows in Archived at once while one request runs in the background. Success is silent. Threads the hub could not archive return to their sections with one toast, and a lost request returns them all. The pending state is in memory only, so a reload shows what the hub recorded.
9. Delete or Backspace on a non-empty selection opens a delete confirmation
   unless focus is in a text-entry target or another Clara dialog, menu, popover,
   select, or sheet is open. Confirming closes it immediately, then writes once
   per thread, four at a time, in the background. Partial failure keeps failed
   rows selected and names them; success focuses a surviving row. Deleting the
   open thread returns to its Space start view only if it is still on screen after
   success; otherwise stay put. Thread actions never change the open Space.
10. The mobile drawer keeps and clears its own selection when closed. With no
    Clear control, a normal row click, Space or search change, or completed
    action clears the selection.

## Edge cases

- **Last-used harness is offline** — the row opens the picker for its other
  online harnesses instead of silently switching.
- **No Location on a directory is online** — that row is disabled.
- **No usable recent harness** — a multi-harness directory with no recent
  thread and no remembered online Location opens the picker.
- **Several harnesses or adapters share a directory** — the menu shows the
  directory once. The newest thread there supplies the default harness and
  model, and the picker names each adapter machine when it is needed.
- **Switching harness on an unsent draft** — the replacement thread keeps the
  typed text and attachments, and the old empty draft is removed.
- **Thread creation fails** — the button returns to normal without navigating.
- **Thread folder is missing** — a send or other location-bound action moves the
  thread to the Project's default or canonical Location on the same harness and
  retries once; if that move fails, the error offers **Move location…**, which
  opens the dialog directly.
- **Done or composer Reopen while running** — both stay hidden until the run
  finishes; the right panel still offers it on an archived thread.
- **Snoozing while running** — the run continues but stays out of Outbox and
  alerts; Reopen stays hidden until it finishes.
- **Partial bulk action failure** — successful threads move or disappear, failed
  rows stay selected with their titles in the toast, and retrying acts only on
  what remains.
- **Open thread deleted in a batch** — Clara returns to the Space start view on
  success; a failure leaves the chat open with the thread selected.
- **Shift-click with no anchor** — the clicked row becomes the anchor and the only
  selected row.
- **Delete or Backspace in search, the composer, or contenteditable text** — the
  shortcut is ignored, as it is for Ctrl, Meta, Alt, key repeat, IME composition,
  or an open dialog or menu.

## Out of scope

- Moving threads between Spaces or Projects, or between harnesses
- Creating, switching, or removing worktrees
- Organizing threads into folders or tags

## Known gaps

- Saved drafts cannot be edited or cancelled from Clara yet; start the draft or
  delete the thread.
- The 50-thread list cap hides older threads except through search.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>
- Create: `client.thread.create({ location: { directory }, harnessID, mode, modeID, model })`; mode resolves from `clara.defaultMode`, with each harness's last mode in `clara.lastMode`.
- Project and Location choice: `resolveSpaceLocationTarget` and `locationHarnessLabels` in `src/features/projects/project-locations.ts`; the last Location is `clara.lastLocation:<projectID>` in local storage.
- Empty-draft discard: `useDiscardEmptyDraft` waits, rechecks the composer,
  `clara.draft.<threadID>`, the latest user and assistant messages, and the
  thread inbox, then removes the thread and closes its tab.
- Sweep: `usePruneEmptyDrafts` runs from the sidebar outside the chat view with
  a 60-second grace period.
- Archive: one thread, **Done**, and a selection all use `archiveThreads` in `src/features/threads/use-archive-threads.ts`, which sends `client.thread.archiveMany`; `pending-archive.ts` holds the rows shown early. Reopen clears `archived` and any snooze metadata.
- Mailbox state: `client.thread.update` with merged `metadata.snoozed` or the `archived` flag; `src/features/threads/engage.ts` clears both on engage.
- Selection: `selectRange`, `pruneSelection`, and `mergeSelectionAfterDelete` in `src/features/threads/thread-selection.ts`.
- Move location: `client.thread.move({ threadID, directory })`; `src/features/threads/use-move-thread.ts` and `src/components/chat/move-thread-dialog.tsx` list same-project, same-harness Locations; `move-thread-dialog-host.tsx` mounts it once in the app shell and `requestMoveThread` opens it; the hub updates stored `location_id` when the destination matches one.
- Bulk actions: `runThreadAction` in
  `src/features/threads/thread-action.ts` writes four at a time through
  `runWithConcurrencySettled`; `thread-action-dialog.tsx` confirms the batch.
- Delete: both entry points dismiss before the write settles; the right panel uses
  `useDeleteThread`, the sidebar `useDeleteThreads`.
- Routes: see the [routing table](../../architecture/overview.md#routing) and
  [chat](../chat/index.md) for the view that opens a thread.
</details>
