---
title: Sessions
description: Find work in the Spaces section, project filter, and five mailbox sections.
sidebar_position: 1
---

# Sessions

## Summary

The sidebar keeps up to five Spaces close and sorts every session into five
mailbox sections so waiting, running, draft, and closed work stay apart. The
Spaces section sits above a separator and the search row, keeps its picker in a
header that always collapses, and can be reordered by dragging a grip. The open
Space is highlighted, the others show what needs attention, and a project filter
beside the search narrows the list without leaving the Space. Monitor Inbox walks
a person through what needs them. A session is a **Brief** by default.

## Read when

| Page                         | Read when…                                                           |
| ---------------------------- | -------------------------------------------------------------------- |
| [lifecycle.md](lifecycle.md) | You are creating, closing, snoozing, reopening, or deleting sessions |
| [spaces.md](spaces.md)       | You are working on Spaces, Projects, Locations, or Space settings    |
| [activity.md](activity.md)   | You are working on the cross-Project Inbox and Outbox view           |

## User flow

1. After connecting, Clara opens the start view with the last Space, or the first when none has been used.
2. The sidebar order is the Spaces section, a separator, the search row, and the
   session list. The Spaces header keeps the picker to the right of its title and
   always collapses the list, even with one Space; with no kept Space it shows
   **No spaces selected** so the picker stays reachable.
3. Spaces can be dragged by their grip handle to reorder the section. The order
   persists and does not switch the open Space; with a grip focused, `Alt+ArrowUp`
   and `Alt+ArrowDown` move it.
4. The filter icon beside the search opens a multi-select of every Project in the
   open Space. All Projects start checked; the last one cannot be unchecked, and
   **Show all projects** clears the filter. A filter changes which sessions,
   section counts, and New targets appear.
5. Choosing a Space opens its start view and loads five sections. Inbox is always
   expanded; the other four collapse. Empty Drafts, Snoozed, and Archived stay
   hidden; Outbox always shows.
6. The person reads Inbox for work that needs them, Outbox for work an agent
   owes, Drafts for unsent sessions, Snoozed for postponed ones, and Archived for closed ones.
7. The search box filters by title and temporarily opens every collapsible
   section.
8. The plus button beside the search box creates a new session and opens its
   composer. With one filtered Project it starts there; with more than one it
   offers the project/directory dropdown. Multi-harness directories use their
   newest harness and last model.
9. Opening a session loads the chat, or the New message view when there is no
   message and no pending draft. The session's composer tab becomes active.
10. **Monitor Inbox** on the start view jumps to the newest Inbox session and
    advances as each one is handled.

## Core business rules

1. **Inbox** holds sessions that need the person: a pending approval or
   question, or an idle session whose latest conversational message is from the
   agent. **Outbox** holds sessions where the agent still owes a reply,
   including every running session. A session awaiting input moves to Inbox
   while its run is still active and returns to Outbox after the reply.
2. Inbox and Outbox read the latest `user` or `assistant` message together with
   live run state. Once a session is idle, the latest message author decides;
   internal messages such as `idle`, `system`, and model switches are ignored. A
   follow-up queued while a run is active is a pending Inbox item. An unread Inbox
   or Outbox turn fills its dot and is named unread until the session is opened.
3. **Drafts** holds sessions with no projected user or assistant message that are
   not running, including sessions whose first message was saved with the
   harness's no-reply mode. A saved draft is shown in the chat and can be
   started from the Start panel.
4. **Snoozed** holds sessions postponed with `metadata.snoozed`, and **Archived**
   holds sessions with a server `archived` timestamp. Archived wins when both
   apply. Title text, including a legacy `[DONE]` suffix, never moves a session
   between sections on its own.
5. Search matches titles and opens every collapsible section without overwriting
   saved collapse state, while Inbox stays expanded. Counts stay visible, except an empty Inbox hides its count.
6. Monitor Inbox targets the newest Inbox session by update time, independent of
   the sidebar search. It jumps when turned on, after Done, Send, Build, or
   saving a draft, and when a session newly enters the Inbox while the start view
   is open. Sessions already in the Inbox when the view opens never redirect, and
   manual navigation is never redirected. The switch is remembered on the device
   and shows the Space's Outbox count as "N agents working".
7. The interface calls a session a **Brief** by default. Settings → Session
   wording replaces that noun in every label, placeholder, toast, and
   notification, with Brief, Task, Session, Action, Run, and Job presets or a
   custom singular word. The harness API and Clara's internal code still use
   `session`.
8. Every row ends its title line with one status mark. Violet pulses for a blocked
   run, red marks a failed latest run, blue a finished Plan awaiting Steer or
   Build, amber an idle reply, green a live run, and grey quiet or snoozed work.
   Filled means unread and a hollow ring means seen, for every state; blocked,
   running, and sub-agent marks pulse. The subtitle adds the last directory when
   the Space has more than one Project.
   Hovering on a pointer device previews harness, provider, model, agent or
   variant, branch, worktree folder, cost, and an archive or reopen shortcut.
9. In Clara Desktop, right-clicking a row opens Clara's own menu: **Mark as
   unread** on a read Inbox or Outbox row that is not open, **Snooze** (or
   **Remove from Snoozed**), **Archive** (or **Reopen** on an archived row), and
   **Delete**. A manual mark fills the status mark until the session is opened;
   a multi-row menu offers **Snooze N**, **Archive N**, and **Delete N** after
   confirmation, and a browser keeps the native link menu.
10. The sidebar keeps at most five Spaces and always includes the open one. At
    five the selector disables the other unchecked rows; opening a Space outside
    the kept list adds it and drops the first other Space. Inactive Spaces show
    their marks with the same violet, red, blue, and amber hues as session rows,
    plus a muted spinner while an agent runs. Dragging a grip or pressing
    `Alt+ArrowUp`/`Alt+ArrowDown` on the focused grip reorders the list, persists
    the order, and leaves the open Space unchanged; the five-Space cap keeps the
    list short enough that reordering never scrolls it.
11. The project filter lists every Project in the open Space and starts with all
    checked. No stored filter means every Project is visible; the last checked
    Project cannot be unchecked and its checkbox is disabled. **Show all projects**
    clears the filter. The filter changes the sessions in the sidebar, the section
    counts, and the New targets: one selected Project starts New immediately there,
    while more than one opens the existing project/directory dropdown. A filtered-out
    session cannot be selected or bulk-acted. The filter is per Space and stored on
    the device at `clara.projectFilter:<spaceID>`.
12. New-thread empty-draft reuse is scoped to the target Project. A filtered new
    thread never reuses an untitled draft from a hidden Project.

## Edge cases

- **No Spaces** — the selector offers **New space**, and the Spaces header still
  renders with the **No spaces selected** line that keeps the picker reachable.
- **One Space** — the header still renders and still collapses the list.
- **Last checked Project** — its checkbox is disabled and the toggle is a no-op;
  **Show all projects** clears the filter instead.
- **Filter hides every matching session** — the list says there are no sessions in
  the selected projects and offers **Show all projects**.
- **Filtered Project removed** — stale IDs are pruned and an empty filter shows
  every remaining Project.
- **One filtered Project** — New starts there immediately; the usual harness and
  model confirmation still applies when that Project has several startable
  locations and no clear default.
- **Several filtered Projects** — New opens the existing project/directory
  dropdown.
- **Open Space outside the selection** — it is added automatically; when the
  list is full, the first other Space is dropped. At five, the selector disables
  the other unchecked rows.
- **No sessions** — the list invites the person to create one; an empty Inbox
  says **Nothing to review**.
- **Search with no matches** — the list says so without clearing the query.
- **Search active** — every collapsible section is temporarily expanded; clearing
  the search restores the saved collapse state.
- **No Inbox sessions while monitoring** — the start view stays with the switch
  on, so monitoring can be turned off, and the next arrival opens automatically.
- **Manual navigation while monitoring** — opening a session outside the Inbox,
  starting a new session, or opening Settings stays put.
- **Inbox still loading on activation** — Clara waits for sessions and mailbox
  signals, then jumps once; navigating first cancels the jump.
- **Inbox request fails** — the current view stays and the switch keeps its saved
  state.
- **Refresh fails** — the last list stays visible with a compact notice; the full
  retry state appears only when nothing is cached.
- **Custom wording is blank** — Clara keeps the current or default noun instead
  of saving an empty label.

## Out of scope

- Organizing sessions into folders or tags
- Sharing, export, or import
- Historical activity, usage charts, or per-file timelines
- Grouping or hiding orchestration worker sessions in this client

## Known gaps

- The active and archived lists each cap at 50 sessions; the cap is not
  discoverable, so older sessions are reached through search.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: see the [routing table](../../architecture/overview.md#routing).
- List: `client.session.list({ space, project, search, archived, limit })`; the
  active list reads 50 and archived pages read 20 with a cursor and **Load more**.
- Mailbox signals load in one batched request per screen: each session's latest
  `user` and `assistant` message plus pending forms, keyed by `time.updated`.
- Section state: `clara.sidebarSections` in local storage; Inbox never stores a
  collapsed state; monitor `clara.monitorInbox`; wording `clara.sessionWording`.
- Active Spaces: `clara.activeSpaces` (max five) in local storage; drag or
  `Alt+ArrowUp`/`Alt+ArrowDown` on a focused grip rewrites the order without
  changing the open Space. The section lives in
  `src/components/spaces/active-spaces-section.tsx`. Inactive probes read the
  newest 12 sessions and share the `sessions` invalidation root.
- Project filter: `clara.projectFilter:<spaceID>` in local storage holds the
  selected Project IDs, or nothing when every Project is visible;
  `src/lib/project-filter.ts` owns normalization,
  `src/features/spaces/project-filter.ts` owns toggling and session scoping, and
  `use-project-filter.ts` prunes stale IDs per Space. `ProjectFilterPopover`
  sits beside the search and the sidebar applies it to sessions, counts, and New
  targets. New-thread draft reuse is scoped through `selectDraftScopeSessions`
  in `src/features/sessions/empty-draft.ts`.
- Inbox monitor: `src/features/sessions/inbox-monitor.tsx` and
  `use-inbox-sessions.ts`.
- Unread: `isSessionUnread` honors a manual `time.unread` marker, then compares
  `time.idle` with `time.viewed`; `useMarkSessionViewed` reports the newest idle
  watermark, clearing the marker too. The row menu writes it through
  `client.session.update({ unread: true })`.
- Related: [lifecycle](lifecycle.md), [spaces](spaces.md), [activity](activity.md), [chat](../chat/index.md).

</details>
