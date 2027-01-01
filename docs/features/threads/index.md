---
title: Threads
description: Find work in the Spaces section, thread filter, and five mailbox sections.
sidebar_position: 1
---

# Threads

## Summary

The sidebar keeps up to five Spaces close and sorts every thread into five
mailbox sections so waiting, running, draft, and closed work stay apart. Spaces
sit above a separator and the search row; its header holds the picker, always
collapses, and supports drag reordering. A thread filter beside the search opens
a dialog for per-Space conditions, narrows threads and counts, and groups sections by Project. Rows are metadata-only: adapters plus inline mailbox signals, never fetched messages.

## User flow

1. After connecting, Clara opens the start view with the last Space, or the first when none has been used. During the current client session, switching to a different Space reopens the thread last open there, while activating the Space already on screen opens its start view placeholder instead, and closing a full-window destination returns to the chat route it was opened from or the last chat route shown, including that remembered thread; the remembered threads and last chat route live only in memory, reset on reload or close, and never carry over to another client. The start view's placeholder content sits over a faint, palette-colored matrix rain where each glyph falls straight down until the pointer hits it: a swipe throws it along with its momentum, a resting pointer makes it slide off, and it then keeps falling from where it ended up, while rain that was not hit is unaffected; clicking the rain pours a short burst of fresh streams out of the pointer, and holding keeps pouring as the pointer moves, the canvas is neither selectable nor draggable, and the placeholder content above it stays selectable. **Use animated background** in [Settings → Appearance](../settings.md), on by default, turns the rain on or off for the start view and threads together, and the device remembers the choice. One canvas in the shell sits behind the center view, outside the scroller. In a thread it is dimmer and answers swipes and clicks only in open space: the gutters, below the last message, or an empty thread. Elements marked `data-rain="none"` (messages, notices, files, the composer, the side panel) ignore the pointer, and `data-rain="swipe"` (placeholder content) takes swipes but no clicks. Off mounts no canvas and never loads the engine chunk. The full-window pages have no rain. A card in the start view lists the three most recently updated active threads, each led by the same status mark as its sidebar row, and reports how many threads are in progress.
2. The sidebar order is the Spaces section, separator, the **Threads** row (search, thread filter, new-thread; the heading yields while search is open), then threads. The sidebar, the terminal client, and settings name the two active sections **Attention** and **Working**; the hub API and harness protocol still carry them as the `inbox` and `outbox` mailbox values. The Spaces header always renders and collapses, shows **No spaces selected**
   when empty, and reorders by dragging or `Alt+ArrowUp`/`Alt+ArrowDown`
   without switching. `Alt+1` through `Alt+5` open a slot in that order.
3. The filter button beside the search opens the **Thread filter** dialog, which builds one custom filter per Space: a root group matches all or any of its groups, each group matches all or any of its conditions, and groups hold conditions only in this phase. Conditions choose Project, Harness, Device, or Case with **is one of**/**is not one of** for the first three and **is any of**/**is none of**/**has a Case**/**has no Case** for Case. Edits stay a draft until **Apply filter**, **Cancel** discards them, and **Clear filter** removes the filter; the dialog holds **Group by project** too. An active filter marks the button, a filtered-empty list offers **Show all threads**, and the filter changes threads, counts, and bulk-action scope while migrating the old project filter.
4. Choosing a Space loads five sections: Attention always expands; Drafts, Working, Snoozed, and Archived collapse, with empty Drafts, Snoozed, and Archived hidden. Attention holds work that needs the person; Working active agent work; grouping shows a collapsible heading per Project that holds threads. Attention and Drafts scroll in the upper region while Working, Snoozed, and Archived stay pinned below it, with their own bounded scroll when long.
5. The search box filters by title and temporarily opens every collapsible
   section. The plus button always opens the composer, in the Project
   last used or the Space default; each Attention project heading has its own **+** button.
6. Opening a thread loads the chat or the New message view.

## Core business rules

1. **Attention** holds threads that need the person: a pending approval or question,
   a failed turn, or an idle thread whose run has stopped. **Working** holds
   threads with an active agent run, including every running thread while a
   reply is still streaming. Attention and Working read each thread's inline hub summary (last
   speaker, awaiting input, last error, plan reply) and live run state. A thread
   without a summary stays in Attention until opened or observed; the sidebar never
   loads messages or forms to group it. Internal `idle`, `system`, and model-switch
   messages are ignored; a queued follow-up stays a pending Attention item. An unread
   Attention or Working turn fills its dot until the thread opens.
2. **Drafts** holds threads whose summary reports no projected user or assistant
   message and that are not running, including a first message saved with the
   harness's no-reply mode, plus this browser's local drafts that carry text.
   Empty local drafts stay only in the composer route. A thread without a summary
   stays in Attention until opened.
   **Snoozed** holds `metadata.snoozed` threads until their snooze time ends, and **Archived** holds threads with
   a server `archived` timestamp; archived wins. Title text, including legacy
   `[DONE]`, never moves a thread; archiving also archives non-fork descendants. Attention orders by `time.inboxed`, when the thread last became a new Attention item: newer thread activity advances it, and a snooze return or archive reopen sets it to the return time. Archived orders by `time.archived`, falling back to `time.updated`; a centered divider a quarter of the sidebar width separates threads archived since local midnight from older rows, with no lines between older days and no divider when one side is empty. The age under the title still shows the last message time (`time.updated`).
3. Search filters loaded active and archived threads by title on each keystroke, then asks the server after a 200 ms pause, cancelling older requests, and adds what it finds. The list never returns to placeholders; the search icon spins until the server answers.
   It opens every collapsible section without overwriting saved collapse state, while Attention stays expanded.
   Counts follow each section label after a middle dot (`Attention · 11`) and
   are omitted at zero; an empty Attention shows a muted dotted tray outline, and an
   empty Working shows nothing below its heading.
4. The start-view card lists up to three open Cases above up to three top-level
   active threads from the Space, newest update first, each linking to its Case
   or thread; the Cases and recent-threads sections and headers hide with no
   open Cases or recent threads respectively, while rows exclude archived and
   snoozed threads and include drafts. The count below reads "N threads in progress" or "No threads in progress." when idle.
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
   otherwise the Project folder. Every row ends with the compact update time (`now`, `5m`, `3h`, `2d`, then month and day). A worktree
   thread keeps naming its Project, not the branch-named folder. Hovering on a pointer device reveals an
   archive or reopen button; hovering the mark itself, not the rest of the row, opens a card over it: status, mode icon (muted for read-only Plan, theme-highlighted for Act and custom modes), Project, branch, model, agent, harness, host.
   The mark is also a details button: tapping or clicking it opens the same card without
   opening the thread, with a docked sidebar placing it beside the row and the drawer
   keeping it inside the viewport. On touch screens, swiping a row left reveals Archive,
   or Reopen for an archived thread, at the trailing edge; it runs only when tapped.
   A check means clean with no commits outside its local base branch, pushed or not; a cross counts what is pending, even squash-merged commits.
7. In Clara Desktop, right-clicking a row opens Clara's own menu: **Mark as unread**
   on a read Attention or Working row that is not open, **Snooze** (or **Remove from
   Snoozed**), **Archive** (or **Reopen**), and **Delete**. A running Working row hides
   **Snooze**, and a draft offers only **Delete**. A manual mark fills the status mark
   until the thread is opened; a multi-row menu offers only actions every selected
   thread can take, with confirmation for **Snooze N**, **Archive N**, and **Delete N**; a browser keeps the native link menu.
8. The sidebar keeps at most five Spaces, always including the open one; at five
   the selector disables other rows, and opening an outside Space drops the first
   other one. Inactive Spaces show one row mark: question, unread, running, then
   seen. Drag or use `Alt+ArrowUp`/`Alt+ArrowDown` to reorder without switching;
   `Alt+1` through `Alt+5` open a slot in that order. The list and its order can
   follow the person across devices; see [sync](../sync.md).
9. The filter button beside the search opens one custom filter per Space: a
   root group matches all or any of one or more groups, each group matches all
   or any of its conditions, and groups contain conditions, not nested groups, in this phase though the stored expression model is recursive so deeper nesting can be added later without changing stored data. A condition selects a field, an operator, and where needed one or more values; values within a condition are alternatives. Project, Harness, and Device use **is one of**/**is not one of**; Case uses **is any of**/**is none of**/**has a Case**/**has no Case** and reads the thread's recorded Case when available; Device choices use the Space's current devices.
   Edits stay a draft: **Apply filter** applies them, **Cancel** discards them, and **Clear filter** removes the filter; the dialog also holds the **Group by project** display switch. An active filter marks the filter button; a filtered-empty list offers **Show all threads**, which clears the filter. The filter applies to loaded active and archived rows, section counts, and bulk-action scope, never to where a new thread starts; a filtered-out thread cannot be selected or bulk-acted.
   It is stored per Space on the device at `clara.threadFilter.v1:<spaceID>`; an existing `clara.projectFilter:<spaceID>` migrates to a Project **is one of** condition for its selected Projects. **Group by project** is a device setting at `clara.groupThreadsByProject` that splits every section into Project-ordered, collapsible headings named by the Project or directory; only groups with threads appear, each count sits beside its label, unresolved threads collect in **Other**, rows drop their directory subtitle, and each Attention heading has a ghost **+** button whose center shares the status-mark column (disabled without an online location). Pinning filters or adding sidebar shortcuts is not part of this phase.
10. New reopens this browser's empty local draft only in the target Project,
    folder, and harness; an empty draft elsewhere is replaced, not reused.

## Edge cases

- **No Spaces or one Space** — the header still renders and collapses.
- **Filter edge** — **Clear filter** removes the active filter; a filtered-empty list offers **Show all threads**, which clears it too. The old project filter
  migrates to a Project **is one of** condition, Device choices follow the Space's current devices, and Case filtering uses the thread's recorded Case when available. A Project group with no threads is hidden, Attention returns to **Nothing to review**, and a collapsed group keeps its state per Space and section.
- **Open Space outside the selection** — added automatically; full drops the first.
- **No threads or search misses** — the list says so and keeps the query. A search with no loaded match reads **Searching…** until the server answers; if it fails, loaded matches stay beside the refresh notice.
- **Start-view card loading** — the card shows a loading line until the thread
  list settles, and an error line when the list fails.
- **Thread without a mailbox summary** — it stays in Attention until opened or a live
  event writes its summary, with no message fetch on load. Non-fork children never become mailbox rows regardless of catalog or lookup failures; saved history retains the public parent and fork classification so offline rows follow the same rule while forks remain top-level.

## Out of scope

- Organizing threads into folders or tags
- Sharing, export, or import
- Historical activity, usage charts, or per-file timelines
- Grouping or hiding orchestration worker threads in this client
- Pinning thread filters or adding sidebar shortcuts
- Nested condition groups inside a group (the stored expression is recursive for later nesting)

## Known gaps

- The active and archived lists each cap at 50 threads; older threads use search.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: see the [routing table](../../architecture/overview.md#routing). Session memory of each Space's last thread and the last chat route lives in `src/features/spaces/active-thread.ts`; ordered space and thread links use `spaceEntryPath` and `threadPath` from `src/lib/routes.ts`, while sidebar Space activation uses `spaceActivationPath` to open the placeholder for the current Space.
- List: `client.thread.list({ space, project, search, archived, limit })`; active
  reads 50 and archived pages read 20 with a cursor and **Load more**. The merged saved-stream cursor advances past scanned rows even when they were already seen, so archived pages stay disjoint and the action ends when both streams are exhausted. Search merges both sources in `src/features/threads/thread-search.ts`. `groupThreadsByMailbox` orders Archived by `time.archived ?? time.updated`, `splitArchivedThreadsByDay` splits the loaded rows at the local day boundary, and `useLocalDayStart` rolls that boundary over at midnight or when the tab returns.
- Mailbox signals arrive inline as optional `signals`, persisted and updated from
  turn/form events, prompts, and the newest opened message page. Grouping makes no
  message request; missing signals keep the Attention fallback. `GET /v1/threads/signals`
  stays as a compatibility summary read. `/v1/events` invalidates the list on turn,
  form, and metadata events only, not token, delta, or tool-progress events; a
  hub-originated `thread.deleted` with a public thread ID removes the row.
- Section state: `clara.sidebarSections`; Attention never stores a collapsed state.
- Active Spaces: `clara.activeSpaces` (max five); drag or `Alt+ArrowUp`/`Alt+ArrowDown` rewrites the order without switching, and `Alt+1` through `Alt+5` open that rendered
  slot (`src/features/spaces/use-space-shortcuts.ts`); inactive probes read the newest 12 threads and share the `threads` invalidation root.
- Thread filter: `clara.threadFilter.v1:<spaceID>` holds the per-Space filter expression, or nothing when no filter is active. The expression is recursive (root group containing groups of conditions) so deeper nesting can be added later without changing stored data, while the phase-one builder allows groups of conditions only; a legacy `clara.projectFilter:<spaceID>` value migrates to a Project **is one of** condition for its selected Project IDs. Device choices use the Space's current devices, Case conditions use each thread's recorded Case when available, and the dialog keeps edits as a draft until **Apply filter**, discards on **Cancel**, and removes on **Clear filter**. New-thread draft reuse uses `selectReusableLocalDraft` in `src/features/threads/local-drafts.ts`. Project grouping stores `clara.groupThreadsByProject` (`on`/`off`) in `src/lib/storage.ts` and collapsed headings at `clara.collapsedProjectGroups` (`src/features/threads/collapsed-project-groups.ts`); `src/features/threads/thread-project-groups.ts` emits only populated Projects plus unresolved **Other** threads, and `SidebarProjectGroup` draws the collapsible heading, count, and Attention **+**.
- Start-view card: `src/components/start/recent-threads-card.tsx`, `src/features/threads/use-start-threads.ts`.
- Unread: `isThreadUnread` honors `time.unread`, then compares `time.idle` with
  `time.viewed`. The hub stamps `clara_threads.idle_at` on `thread.idle` and supplies it when a harness reports no idle time (Claude Code, Pi, Antigravity). `useMarkThreadViewed` reports the newest idle watermark, or none to clear only a manual mark, and the hub then publishes `thread.viewed`. Landing on a thread, including through a notification link, counts as viewing while the page is visible even before the window reports focus; a later unread turn in an already open unfocused page waits for focus. A successful report also invalidates the local thread and list queries. The row menu writes `client.thread.update({ unread: true })`, which the hub announces as `thread.metadata.updated`.
- Related: [lifecycle](lifecycle.md), [resuming](resume.md), [spaces](spaces.md), [history](history.md), [activity](activity.md), [chat](../chat/index.md).

</details>
