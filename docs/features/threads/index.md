---
title: Threads
description: Find work in the Spaces section, project filter, and five mailbox sections.
sidebar_position: 1
---

# Threads

## Summary

The sidebar keeps up to five Spaces close and sorts every thread into five
mailbox sections so waiting, running, draft, and closed work stay apart. Spaces
sit above a separator and the search row; their header holds the picker, always
collapses, and supports drag reordering. A project filter beside the search
narrows threads, section counts, and New targets, and its popover groups every
section by Project. Monitor Inbox walks a person through what needs them. A thread is a **Thread** by default.

## User flow

1. After connecting, Clara opens the start view with the last Space, or the first when none has been used. Its placeholder content sits over a faint, palette-colored matrix rain where each glyph falls straight down, flows around the pointer with a little inertia while it touches it, and then falls straight again; clicking the rain drops a short burst of fresh streams at the pointer, the canvas is neither selectable nor draggable, and the placeholder content above it stays selectable; a **Matrix rain** switch in the bottom-right corner turns it off, and the device remembers the choice.
2. The sidebar order is the Spaces section, separator, search row, then threads.
   The Spaces header always renders and collapses, shows **No spaces selected**
   when empty, and reorders by dragging or `Alt+ArrowUp`/`Alt+ArrowDown`
   without switching. `Alt+1` through `Alt+5` open a slot in that order.
3. The filter icon beside the search lists every Project in the open Space. All
   start checked; the last cannot be unchecked, and **Show all projects** clears
   the filter. It changes threads, counts, and New targets, and holds **Group by project**.
4. Choosing a Space loads five sections: Inbox always expands; Drafts, Outbox,
   Snoozed, and Archived collapse, with empty Drafts, Snoozed, and Archived
   hidden. Inbox holds work that needs the person; Outbox work an agent owes; grouping shows a collapsible heading per Project that holds threads.
5. The search box filters by title and temporarily opens every collapsible
   section. The plus button creates a thread and opens its composer: one
   filtered Project starts there, more offer the project/directory dropdown; each Inbox project heading has its own **+** button.
6. Opening a thread loads the chat or the New message view. **Monitor Inbox**
   jumps to the newest Inbox thread and advances as each one is handled.

## Core business rules

1. **Inbox** holds threads that need the person: a pending approval or question,
   or an idle thread whose latest conversational message is from the agent.
   **Outbox** holds threads where the agent still owes a reply, including every
   running thread. Inbox and Outbox read the latest `user` or `assistant`
   message with live run state; once idle, the latest author decides. Internal
   messages such as `idle`, `system`, and model switches are ignored, while a
   follow-up queued during a run is a pending Inbox item. An unread Inbox or
   Outbox turn fills its dot until the thread is opened.
2. **Drafts** holds threads with no projected user or assistant message that are
   not running, including a first message saved with the harness's no-reply mode.
   A saved draft is shown in the chat and can be started from the Start panel.
   **Snoozed** holds `metadata.snoozed` threads, and **Archived** holds threads
   with a server `archived` timestamp. Archived wins when both apply; title text,
   including a legacy `[DONE]` suffix, never moves a thread between sections.
   Archiving a thread also archives its non-fork sub-agent descendants, and
   reopening it restores them.
3. Search matches titles and opens every collapsible section without overwriting
   saved collapse state, while Inbox stays expanded. Counts stay visible, except
   an empty Inbox hides its count.
4. Monitor Inbox targets the newest Inbox thread by update time, independent of
   the sidebar search. It jumps when turned on, after Done, Send, Build, or a
   draft save, and when a thread enters the Inbox while the start view is open.
   Threads already in the Inbox when the view opens never redirect, and manual
   navigation is never redirected. The device remembers the switch and shows the
   Space's Outbox count as "N agents working".
5. Every Clara conversation is a **Thread**. The interface uses that noun in
   every label, placeholder, toast, and notification; there is no configurable
   naming. The harness keeps its own **harness session** behind the Thread, and
   the protocol names it with a `threadID`.
6. Every row ends its title line with one status mark. Violet pulses for a blocked
   run, red marks a failed latest run, blue a finished Plan awaiting Steer or
   Build, amber an idle reply, green a live run, and grey quiet or snoozed work.
   Filled means unread and a hollow ring means seen, for every state; blocked,
   running, and sub-agent marks pulse. The subtitle adds the thread's Project
   when the Space has more than one Project: the Location label when one is set,
   otherwise the Project folder. A worktree thread keeps naming its Project, not
   the branch-named folder. Hovering on a pointer device previews its status
   label and mark, harness, provider, model, agent or variant, active branch,
   worktree folder, cost, and an archive or reopen shortcut.
7. In Clara Desktop, right-clicking a row opens Clara's own menu: **Mark as
   unread** on a read Inbox or Outbox row that is not open, **Snooze** (or
   **Remove from Snoozed**), **Archive** (or **Reopen**), and **Delete**. A manual
   mark fills the status mark until the thread is opened; a multi-row menu offers
   **Snooze N**, **Archive N**, and **Delete N** after confirmation, and a browser
   keeps the native link menu.
8. The sidebar keeps at most five Spaces and always includes the open one; at
   five the selector disables other rows, and opening an outside Space drops the
   first other one. Inactive Spaces show thread-row marks plus a spinner. Drag
   or use `Alt+ArrowUp`/`Alt+ArrowDown` to reorder without switching;
   `Alt+1` through `Alt+5` open a slot in that order.
9. The project filter lists every Project in the open Space and starts checked.
   No stored filter shows all; the last checked Project cannot be unchecked and
   its checkbox is disabled. **Show all projects** clears the filter. It changes
   threads, counts, and New targets: one Project starts New immediately, while
   more open the directory dropdown. A filtered-out thread cannot be selected
   or bulk-acted. It is per Space at `clara.projectFilter:<spaceID>`. **Group by project** is a device setting at `clara.groupThreadsByProject` that splits every section into Project-ordered, collapsible headings named by the Project or directory; only groups with threads appear, each count sits beside its label, unresolved threads collect in **Other**, rows drop their directory subtitle, and each Inbox heading has a ghost **+** button whose center shares the status-mark column (disabled without an online location). The global **New thread** menu is unchanged.
10. New-thread empty-draft reuse is scoped to the target Project, so a filtered
    new thread never reuses a draft from a hidden Project.

## Edge cases

- **No Spaces or one Space** — the header still renders and collapses.
- **Filter edge** — the last Project cannot be unchecked; **Show all** clears it;
  removed IDs are pruned, and no matches offers **Show all projects**; a Project group with no threads is hidden, Inbox returns to **Nothing to review**, and a collapsed group keeps its state per Space and section.
- **Open Space outside the selection** — added automatically; full drops the first.
- **No threads or search misses** — the list says so and keeps the query.
- **Monitoring or refresh trouble** — the switch, view, and last list stay put.
- **Mailbox signals still loading** — a thread awaiting its own signals stays
  hidden until they settle; resolved rows keep rendering. A non-fork child is
  never a mailbox row, so no harness catalog and no failed lookup can admit one.

## Out of scope

- Organizing threads into folders or tags
- Sharing, export, or import
- Historical activity, usage charts, or per-file timelines
- Grouping or hiding orchestration worker threads in this client

## Known gaps

- The active and archived lists each cap at 50 threads; older threads use search.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: see the [routing table](../../architecture/overview.md#routing).
- List: `client.thread.list({ space, project, search, archived, limit })`; active
  reads 50 and archived pages read 20 with a cursor and **Load more**.
- Mailbox signals load in one batched request per screen: each thread's latest
  `user` and `assistant` message plus pending forms, keyed by `time.updated`.
- Section state: `clara.sidebarSections`; Inbox never stores a collapsed state;
  monitor `clara.monitorInbox`.
- Active Spaces: `clara.activeSpaces` (max five); drag or
  `Alt+ArrowUp`/`Alt+ArrowDown` rewrites the order without switching, and
  `Alt+1` through `Alt+5` open that rendered slot
  (`src/features/spaces/use-space-shortcuts.ts`). Inactive probes read the newest
  12 threads and share the `threads` invalidation root.
- Project filter: `clara.projectFilter:<spaceID>` holds selected Project IDs, or
  nothing when all are visible. `src/lib/project-filter.ts` normalizes,
  `src/features/spaces/project-filter.ts` toggles and scopes threads,
  `use-project-filter.ts` prunes stale IDs, and `ProjectFilterPopover` sits beside
  the search. New-thread draft reuse uses `selectDraftScopeThreads` in
  `src/features/threads/empty-draft.ts`. Project grouping stores `clara.groupThreadsByProject` (`on`/`off`) in `src/lib/storage.ts` and collapsed headings at `clara.collapsedProjectGroups` (`src/features/threads/collapsed-project-groups.ts`); `src/features/threads/thread-project-groups.ts` emits only populated Projects plus unresolved **Other** threads, and `SidebarProjectGroup` draws the collapsible heading, count, and Inbox **+**.
- Inbox monitor: `src/features/threads/inbox-monitor.tsx`, `use-inbox-threads.ts`.
- Unread: `isThreadUnread` honors `time.unread`, then compares `time.idle` with
  `time.viewed`; `useMarkThreadViewed` reports the newest idle watermark,
  clearing the marker. The row menu writes `client.thread.update({ unread: true })`.
- Related: [lifecycle](lifecycle.md), [spaces](spaces.md), [history](history.md), [activity](activity.md), [chat](../chat/index.md).

</details>
