---
title: Session lifecycle
description: Create, close, snooze, reopen, and delete sessions.
sidebar_position: 2
---

# Session lifecycle

## Summary

A session moves through the browser from a new draft to running work and then to
a closed state. This page covers the actions that move it: New session and its
Project and Location choice, empty-draft cleanup, Done, snooze, archive, reopen,
delete, and bulk actions from the right-click menu. The mailbox sections are defined in
[index.md](index.md).

## User flow

1. **New session** creates a session in the selected Space's Project, or opens
   the Space's existing empty untitled draft. With several unique Project
   directories the button opens a menu; otherwise it uses the last directory.
2. A directory with more than one active harness uses the harness from its newest session, then the Space's remembered Location in that directory. It asks for a harness and model only when neither is usable, and an unsent, unsaved draft can switch harnesses without losing its content; sending or saving the first message fixes the harness.
3. The new empty session appears in Drafts with its composer focused, ready for
   a first prompt.
4. Sending the first prompt moves the session to Outbox as soon as the harness
   accepts it.
5. **Done** in the composer's send menu archives the session without renaming it
   and returns to the Space's start view, or opens the next Inbox session while
   Monitor Inbox is active. An empty draft offers **Delete empty draft** instead.
6. Snooze postpones a session until it is reopened or engaged. Sending a reply,
   starting work, saving a draft, or answering a request also unarchives it, and
   an archived or snoozed session still offers **Reopen** in the send menu.
7. A normal click selects and opens a session. Shift-click or Shift+Enter extends
   the selection from the anchor.
8. In Clara Desktop, right-click a selection to snooze, archive, or delete it
   after one confirmation. Delete or Backspace opens the same confirmation.
9. Leaving an untitled draft with nothing in it discards the empty session; the check re-reads the session and composer after the view leaves, so a slow load or quick switch does not leave the row behind.

## Core business rules

1. New session rows are unique linked directories, not one per harness. Each
   row shows the Location label or folder name, a VCS chip when a harness
   reports one, and the machine host; hovering reveals the directory's harness
   marks with offline ones dimmed and the full path. A directory with one usable
   harness creates immediately; with more than one, Clara uses the newest
   session's harness, then the remembered Location, or opens the picker when
   neither is usable. A row needs one online linked Location.
2. A new session inherits the most recent model on the chosen harness, unless a picker chose one; a harness without a recent session uses its default, and hidden models are never inherited. An unsent draft may switch harness and model; sending or saving fixes the harness while later model switches stay available. Its agent follows **Default agent**; a specific agent is staged for an empty draft and applied with its first send.
3. New session reuses an existing empty untitled draft in the Space instead of adding another and removes the extra confirmed-empty drafts. Leaving an untitled session with no user or assistant message, no composer text or attachments, no saved draft, and no waiting request removes it; the check re-reads the fresh session, run state, messages, inbox, and forms after the view leaves, and the list sweep retries a failed check. Titled, running, archived, and snoozed sessions are kept, and selection or an idle note does not count as content. Old untitled empty sessions are swept from the list when the chat view is closed.
4. **Done** sets the archived flag without changing the title and is hidden while
   the agent runs and on snoozed sessions. **Delete empty draft** removes a
   non-archived draft immediately. Archive state comes only from the server's
   `archived` timestamp, and snooze state only from `metadata.snoozed`.
5. Snoozed sessions leave Inbox, Outbox, and Drafts. Sending a reply, starting
   work, requesting a plan, running a command, saving a draft, or answering a
   permission or question clears the snooze marker. The same actions clear an
   archive marker first, so an archived session that resumes work returns to
   Inbox or Outbox. Snoozed sessions do not trigger desktop notifications, inbox
   sounds, or Monitor Inbox.
6. **Reopen** clears the archived flag and any snooze metadata without changing
   the title. It works while idle; the header's more menu offers it on an
   archived session regardless of run state, without starting a new turn.
7. A normal click opens a session and makes its row the anchor. Shift-click or
   Shift+Enter selects the inclusive rendered range from the anchor in section
   order (Inbox, Drafts, Outbox, Snoozed, Archived); collapsed sections contribute
   no rows. A Space change, search change, or successful action clears the
   selection, and a refresh prunes IDs that disappeared. No selection card shows.
8. In Clara Desktop, right-clicking one row keeps the single-row menu. With more
   than one row selected, the menu becomes plural: **Snooze N**, **Archive N**,
   and **Delete N**. Right-clicking outside the selection resets it to that row.
   Every bulk action opens a confirmation and applies to the snapshotted rows.
9. Delete or Backspace on a non-empty selection opens a delete confirmation
   unless focus is in a text-entry target or another Clara dialog, menu, popover,
   select, or sheet is open. Confirming closes it immediately, then writes once
   per session, four at a time, in the background. Partial failure keeps failed
   rows selected and names them; success focuses a surviving row. Deleting the
   open session returns to its Space start view after success; session actions
   never change the open Space.
10. The mobile drawer keeps and clears its own selection when closed. With no
    Clear control, a normal row click, Space or search change, or completed
    action clears the selection.

## Edge cases

- **Last-used harness is offline** — the row opens the picker for its other
  online harnesses instead of silently switching.
- **No Location on a directory is online** — that row is disabled.
- **No usable recent harness** — a multi-harness directory with no recent
  session and no remembered online Location opens the picker.
- **Several harnesses or adapters share a directory** — the menu shows the
  directory once. The newest session there supplies the default harness and
  model, and the picker names each adapter host when it is needed.
- **Switching harness on an unsent draft** — the replacement session keeps the
  typed text and attachments, and the old empty draft is removed.
- **Session creation fails** — the button returns to normal without navigating.
- **Done or composer Reopen while running** — both stay hidden until the run
  finishes; the header's more menu still offers Reopen on an archived session.
- **Snoozing while running** — the run continues but stays out of Outbox and
  alerts; Reopen stays hidden until it finishes.
- **Partial bulk action failure** — successful sessions move or disappear, failed
  rows stay selected with their titles in the toast, and retrying acts only on
  what remains.
- **Open session deleted in a batch** — Clara returns to the Space start view on
  success; a failure leaves the chat open with the session selected.
- **Shift-click with no anchor** — the clicked row becomes the anchor and the only
  selected row.
- **Delete or Backspace in search, the composer, or contenteditable text** — the
  shortcut is ignored, as it is for Ctrl, Meta, Alt, key repeat, IME composition,
  or an open dialog or menu.

## Out of scope

- Moving sessions between Spaces or Projects, or between harnesses
- Creating, switching, or removing worktrees
- Organizing sessions into folders or tags

## Known gaps

- Saved drafts cannot be edited or cancelled from Clara yet; start the draft or
  delete the session.
- The 50-session list cap hides older sessions except through search.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>
- Create: `client.session.create({ location: { directory }, harnessID, agent, model })`;
  `agent` resolves from `clara.defaultAgent` and `clara.lastAgent`.
- Project and Location choice: `resolveSpaceLocationTarget` and
  `locationHarnessLabels` in `src/features/projects/project-locations.ts`; the
  last Location is `clara.lastLocation:<projectID>` in local storage.
- Empty-draft discard: `useDiscardEmptyDraft` waits, rechecks the composer,
  `clara.draft.<sessionID>`, the latest user and assistant messages, and the
  session inbox, then removes the session and closes its tab.
- Sweep: `usePruneEmptyDrafts` runs from the sidebar outside the chat view with
  a 60-second grace period.
- Done: `client.session.update({ sessionID, archived: true })`; Reopen clears
  `archived` and any snooze metadata.
- Mailbox state: `client.session.update` with merged `metadata.snoozed` or the
  `archived` flag; `src/features/sessions/engage.ts` clears both on engage.
- Selection: `selectRange`, `pruneSelection`, and `mergeSelectionAfterDelete` in
  `src/features/sessions/session-selection.ts`.
- Bulk actions: `runSessionAction` in
  `src/features/sessions/session-action.ts` writes four at a time through
  `runWithConcurrencySettled`; `session-action-dialog.tsx` confirms the batch.
- Delete: both entry points dismiss before the write settles; the header uses
  `useDeleteSession`, the sidebar `useDeleteSessions`.
- Routes: see the [routing table](../../architecture/overview.md#routing) and
  [chat](../chat/index.md) for the view that opens a session.
</details>
