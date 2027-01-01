---
title: Thread lifecycle
description: Create, close, snooze, reopen, and delete threads.
sidebar_position: 2
---

# Thread lifecycle

## Summary

A thread moves through the browser from a local unsent draft to running work and then to a closed state. This page covers the actions that move it: New thread and its Project and Location choice, local draft reuse, first-send creation, snooze, archive, reopen, delete, and bulk actions from the right-click menu. The mailbox sections are defined in [index.md](index.md).

## User flow

1. **New thread** opens the composer in the Project last used in the Space, then its default Project, reopening this browser's empty local draft when it is already there. It never shows a menu or asks for a harness first, and opens no hub thread.
2. An unsent, unsaved draft is local to this browser and can change Project or Device, harness, and model in the composer without losing its content; sending or saving the first message fixes the Project and harness.
3. The local draft opens in the composer focused, ready for a first prompt. Once it has text it also appears in this browser's Drafts section; an empty local draft has no sidebar row.
4. Sending the first prompt creates the hub thread and moves it to Working while the harness runs it. Closing the draft without sending leaves no hub record.
5. **Archive** in the right panel's thread actions archives the thread without
   renaming it. An empty draft offers **Delete** there instead.
6. Snooze postpones a thread until the snooze time ends or it is reopened or engaged. **Settings → Preferences → Snooze time** offers 30 minutes, 1 hour, 4 hours, 1 day (the default), 3 days, or 1 week. Sending a reply, starting work, saving a draft, or answering a request also unarchives it, and the right panel's thread actions offer **Reopen** on an archived thread or **Unsnooze** on a snoozed thread.
7. A normal click selects and opens a thread. Shift-click or Shift+Enter extends
   the selection from the anchor.
8. In Clara Desktop, right-click a selection to snooze, archive, or delete it
   after one confirmation. Delete or Backspace opens the same confirmation.
9. Leaving a draft never deletes it. An empty local draft waits in the composer route until **New** reopens or replaces it; a local draft with text also stays in Drafts.

## Core business rules

1. In a Project, New uses the Location last used, then another harness on that Device, preferring the Project's default Location and the newest thread's harness. When that Device is offline it uses the Project on another Device; when the whole Project is offline it uses the Space default, then the first Project online. Leaving the expected Project or Device turns the composer's project picker amber with the reason, until the person picks a Project, picks the same one, or sends. The last-used Project changes only then.
2. A new thread inherits the most recent model on the chosen harness; a harness without a recent thread uses its default, and hidden models are never inherited. An unsent draft may switch harness and model; sending or saving fixes the harness while later model switches stay available. Its mode follows **Default mode**; a Plan or Act choice is staged for an empty draft and applied with its first send.
3. Each browser keeps at most one untitled local draft with no input. **New** reopens that draft when it is already in the target Project, folder, and harness, and resets its model, mode, and staged choices to what a new thread would get. When it is elsewhere, New creates a local draft and removes the old empty one. A local draft with cached text or attachments is not empty, so New leaves it and creates another. Drafts are local to the browser that made them and never appear on another device. Sending, queuing, running a command, or **Save as draft** creates the hub thread from the local draft; Save as draft is the only explicit way to put an unsent draft on the hub. There is no background or on-leave cleanup of local drafts.
4. **Archive** sets the archived flag without changing the title and covers the sub-agent tree. **Delete** removes a local draft immediately and deletes a hub thread on the server. The hub accepts every thread delete at once and idempotently, even when the adapter is offline, missing, or rejects its own delete. It removes the thread's registry row, saved history, notes, stars, and Case links immediately, keeps a durable pending delete, and retries the harness-side delete later. Until that pending delete clears, the thread stays hidden from lists, search, direct reads, messages, context, the monitor, activity, inbox and permissions, push, saved history, Case trees, and event streams, and late adapter events never recreate it. Archive state comes only from the server's `archived` timestamp and
   `metadata.snoozed`. Every single-thread archive shows the result before the
   hub answers. If the hub cannot archive the thread, it returns to its section
   with one toast, and the typed draft is kept. Sending and Reopen wait until
   the archive settles. A single-thread archive first reads the thread's Git state and asks only on a known finding: uncommitted files, commits outside the base branch, a worktree still on disk, or a run still working. The dialog offers **Archive anyway**, **Ask the agent to finish** (a prompt to commit, merge, and clean up, in place of archiving), and **Cancel**. Landed or unreadable work, and a harness silent for 2.5 seconds, archive without asking; bulk archives are not checked.
5. Snoozed threads leave Attention, Working, and Drafts. Sending a reply, starting work, requesting a plan, running a command, saving a draft, or answering a permission or question clears the snooze marker. The same actions clear an archive marker first, so an archived thread that resumes work returns to Attention or Working. Snoozed threads do not trigger desktop notifications or Attention sounds. When the snooze time ends, the hub clears the marker itself and marks the thread unread, except an empty draft; the thread then returns to Attention, Working, or Drafts by the usual mailbox rules. The time is one hub-wide value measured from the first snooze, so changing it also applies to threads already snoozed.
6. **Reopen** clears the archived flag and any snooze metadata without changing the title, and restores its sub-agent tree. It works while idle and adds no new turn; the right panel's thread actions offer it on an archived thread regardless of state.
7. A normal click opens a thread and makes its row the anchor. Shift-click or
   Shift+Enter selects the inclusive rendered range from the anchor in section
   order (Attention, Drafts, Working, Snoozed, Archived); collapsed sections contribute
   no rows. A Space change, search change, or successful action clears the
   selection, and a refresh prunes IDs that disappeared, including a
   pending-deleted thread. No selection card shows.
8. In Clara Desktop, right-clicking one row keeps the single-row menu. With more
   than one row selected, the menu becomes plural: **Snooze N**, **Archive N**,
   and **Delete N**. Right-clicking outside the selection resets it to that row.
   Every bulk action opens a confirmation and applies to the snapshotted rows.
   Confirming an archive closes it, clears the selection, and shows the rows in Archived at once while one request runs in the background. Success is silent. Threads the hub could not archive return to their sections with one toast, and a lost request returns them all. The pending state is in memory only, so a reload shows what the hub recorded.
9. Delete or Backspace on a non-empty selection opens a delete confirmation unless focus is in a text-entry target or another Clara dialog, menu, popover, select, or sheet is open. Confirming closes it immediately, then writes once per thread, four at a time, in the background. A single delete shows the real hub or network failure reason in its toast. Partial failure keeps failed rows selected and names them with each distinct reason; success focuses a surviving row. Deleting the open thread returns to its Space start view only if it is still on screen after success; otherwise stay put. Thread actions never change the open Space.
10. The mobile drawer keeps and clears its own selection when closed. With no
    Clear control, a normal row click, Space or search change, or completed
    action clears the selection.

## Edge cases

- **Nothing is online** — the New button is disabled and says why.
- **Squash-merged or rebased work** — its commits still count as outside the base, so Archive asks.
- **Folder missing** — a Project whose folder is gone counts as offline for New.
- **Draft linked to a Case** — the project picker is hidden; the Case fixes it.
- **Local draft on another device** — it never appears there; only its browser
  keeps the text and row until the draft is sent or deleted.
- **Switching project or harness on an unsent draft** — the local draft keeps
  the typed text and attachments and updates its Project, Device, and harness
  in place without creating or removing a hub thread.
- **Thread creation fails** — the button returns to normal without navigating.
- **Turn fails without output** — the adapter records an assistant error
  message, the thread moves to Attention with its error mark, and the failed prompt
  stays in history.
- **Thread folder is missing** — a send or other location-bound action moves the
  thread to the Project's default or canonical Location on the same harness and
  retries once; if that move fails, the error offers **Move location…**, which
  opens the dialog directly.
- **Reopen while running** — the right panel's thread actions still offer Reopen on an archived thread; Snooze stays hidden until the run finishes.
- **Snoozing while running** — the run continues but stays out of Working and
  alerts; Reopen stays hidden until it finishes.
- **Snooze ends with no client open or an offline harness** — the hub still returns the thread. A hub that was off returns overdue threads when it starts.
- **Snoozed and archived** — an archived thread stays archived when its snooze time passes; Reopen clears both.
- **Partial bulk action failure** — successful threads move or disappear, failed
  rows stay selected with their titles and distinct reasons in the toast, and
  retrying acts only on what remains.
- **Delete while the harness is offline or missing** — Clara accepts the delete, removes the thread at once, hides it everywhere, and finishes deleting the harness copy later; late adapter events do not bring it back.
- **Adapter rejects its delete** — Clara keeps its own delete and retries the harness delete on hub start, adapter reconnect, and capped backoff until it succeeds or the adapter reports the thread gone.
- **Open thread deleted in a batch** — Clara returns to the Space start view on
  success; a failure leaves the chat open with the thread selected.
- **Shift-click with no anchor** — the clicked row becomes the anchor and the only
  selected row.
- **Delete or Backspace in search, the composer, or contenteditable text** — the
  shortcut is ignored, as it is for Ctrl, Meta, Alt, key repeat, IME composition,
  or an open dialog or menu.

## Out of scope

- Choosing a snooze time per thread, custom lengths, or an alert when one ends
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
- One local draft: `useStartThread` creates and reuses records in
  `src/features/threads/local-drafts.ts` (`clara.localDrafts.v1`, with text in
  `clara.draft.<draftID>`). `hasUnsentInput` in
  `src/features/chat/unsent-input.ts` covers cached text and in-memory
  attachments; `selectReusableLocalDraft` matches Project, harness, and folder.
- Local draft screen: `ThreadPage` routes `local-draft-*` IDs to
  `pages/local-draft-page.tsx`; `useComposerTarget` and the sidebar read local
  drafts directly without a hub thread request. Local drafts with text appear
  in Drafts only for this browser.
- First send: `useLocalDraftMaterializer` creates the hub thread from the local
  record on send, queue, command, or Save as draft, moves the route and tab to
  the new ID, and deletes the empty hub thread if the action fails.
- Legacy cleanup: `useLegacyDraftMigration` converts this browser's old
  `clara.ownDrafts` rows into local drafts and deletes their empty hub rows;
  the hub also prunes untitled message-free registry rows without history.
- Hub delete: `ThreadDeletionService` in `src/threads/deletions.ts` accepts `DELETE /v1/threads/:threadID` idempotently (`204` even for unknown or already-gone IDs) without waiting for the adapter, removes history, notes, stars, Case links, and the `clara_threads` row (`removeThread`), stores a `thread_deletions` pending row with public/harness/native IDs, broadcasts hub-originated `thread.deleted` with public IDs, and retries on hub start, reconnect, and capped backoff until success or adapter `404` clears it; failures log IDs, code/message, and cause.
- Archive: one thread, the right panel's Archive, and a selection all use `archiveThreads` in `src/features/threads/use-archive-threads.ts`, which sends `client.thread.archiveMany`; `pending-archive.ts` holds the rows shown early. Reopen clears `archived` and any snooze metadata.
- Mailbox state: `client.thread.update` with merged `metadata.snoozed` or the `archived` flag; `src/features/threads/engage.ts` clears both on engage.
- Snooze time: `GET/PATCH /v1/snooze` with `{ durationMs }`, stored as `snooze.durationMs`; the lengths are `SNOOZE_DURATIONS_MS` in shared types. `SnoozeExpiry` in the hub's `src/threads/snooze-expiry.ts` checks `clara_threads.snoozed_at` at start, every minute, and after a change, then publishes `thread.metadata.updated`. That event only reaches clients while the harness is online, so `useThreads` also refetches every minute while its list holds a snoozed thread.
- Selection: `selectRange`, `pruneSelection`, and `mergeSelectionAfterDelete` in `src/features/threads/thread-selection.ts`.
- Move location: `client.thread.move({ threadID, directory })`; `src/features/threads/use-move-thread.ts` and `src/components/chat/move-thread-dialog.tsx` list same-project, same-harness Locations; `move-thread-dialog-host.tsx` mounts it once in the app shell and `requestMoveThread` opens it; the hub updates stored `location_id` when the destination matches one.
- Bulk actions: `runThreadAction` in
  `src/features/threads/thread-action.ts` writes four at a time through
  `runWithConcurrencySettled`; `thread-action-dialog.tsx` confirms the batch.
- Delete: both entry points dismiss before the write settles; the right panel uses `useDeleteThread`, the sidebar `useDeleteThreads`. A single failure shows `showDeleteThreadFailureToast`, and a bulk failure names failed threads and distinct reasons (`describeThreadActionOutcome`).
- Routes: see the [routing table](../../architecture/overview.md#routing) and
  [chat](../chat/index.md) for the view that opens a thread.
</details>
