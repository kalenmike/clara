---
title: Sessions
description: Find work in the Spaces section, project filter, and five mailbox sections.
sidebar_position: 1
---

# Sessions

## Summary

The sidebar keeps up to five Spaces close and sorts every session into five
mailbox sections so waiting, running, draft, and closed work stay apart. Spaces
sit above a separator and the search row; their header holds the picker, always
collapses, and supports drag reordering. A project filter beside the search
narrows sessions, section counts, and New targets. Monitor Inbox walks a person
through what needs them. A session is a **Brief** by default.

## User flow

1. After connecting, Clara opens the start view with the last Space, or the first when none has been used.
2. The sidebar order is the Spaces section, a separator, the search row, and the
   session list. The Spaces header keeps its picker, always collapses even with
   one Space, and shows **No spaces selected** when empty. Drag the Space icon,
   or press `Alt+ArrowUp`/`Alt+ArrowDown`, to reorder; the order persists and
   does not switch the open Space.
3. The filter icon beside the search lists every Project in the open Space. All
   start checked; the last cannot be unchecked, and **Show all projects** clears
   the filter. It changes sessions, counts, and New targets.
4. Choosing a Space loads five sections: Inbox always expands; Drafts, Outbox,
   Snoozed, and Archived collapse, with empty Drafts, Snoozed, and Archived
   hidden. Inbox holds work that needs the person; Outbox work an agent owes.
5. The search box filters by title and temporarily opens every collapsible
   section. The plus button creates a session and opens its composer: one
   filtered Project starts there, more offer the project/directory dropdown.
6. Opening a session loads the chat or the New message view. **Monitor Inbox**
   jumps to the newest Inbox session and advances as each one is handled.

## Core business rules

1. **Inbox** holds sessions that need the person: a pending approval or question,
   or an idle session whose latest conversational message is from the agent.
   **Outbox** holds sessions where the agent still owes a reply, including every
   running session. Inbox and Outbox read the latest `user` or `assistant`
   message with live run state; once idle, the latest author decides. Internal
   messages such as `idle`, `system`, and model switches are ignored, while a
   follow-up queued during a run is a pending Inbox item. An unread Inbox or
   Outbox turn fills its dot until the session is opened.
2. **Drafts** holds sessions with no projected user or assistant message that are
   not running, including a first message saved with the harness's no-reply mode.
   A saved draft is shown in the chat and can be started from the Start panel.
   **Snoozed** holds `metadata.snoozed` sessions, and **Archived** holds sessions
   with a server `archived` timestamp. Archived wins when both apply; title text,
   including a legacy `[DONE]` suffix, never moves a session between sections.
3. Search matches titles and opens every collapsible section without overwriting
   saved collapse state, while Inbox stays expanded. Counts stay visible, except
   an empty Inbox hides its count.
4. Monitor Inbox targets the newest Inbox session by update time, independent of
   the sidebar search. It jumps when turned on, after Done, Send, Build, or a
   draft save, and when a session enters the Inbox while the start view is open.
   Sessions already in the Inbox when the view opens never redirect, and manual
   navigation is never redirected. The device remembers the switch and shows the
   Space's Outbox count as "N agents working".
5. The interface calls a session a **Brief** by default. Settings → Session
   wording replaces that noun in every label, placeholder, toast, and
   notification, with Brief, Task, Session, Action, Run, and Job presets or a
   custom singular word. The harness API and Clara's internal code still use
   `session`.
6. Every row ends its title line with one status mark. Violet pulses for a blocked
   run, red marks a failed latest run, blue a finished Plan awaiting Steer or
   Build, amber an idle reply, green a live run, and grey quiet or snoozed work.
   Filled means unread and a hollow ring means seen, for every state; blocked,
   running, and sub-agent marks pulse. The subtitle adds the last directory when
   the Space has more than one Project. Hovering on a pointer device previews
   its status label and mark, harness, provider, model, agent or variant, branch,
   worktree folder, cost, and an archive or reopen shortcut.
7. In Clara Desktop, right-clicking a row opens Clara's own menu: **Mark as
   unread** on a read Inbox or Outbox row that is not open, **Snooze** (or
   **Remove from Snoozed**), **Archive** (or **Reopen**), and **Delete**. A manual
   mark fills the status mark until the session is opened; a multi-row menu offers
   **Snooze N**, **Archive N**, and **Delete N** after confirmation, and a browser
   keeps the native link menu.
8. The sidebar keeps at most five Spaces and always includes the open one. At
   five the selector disables the other rows; opening a Space outside the list
   adds it and drops the first other Space. Inactive Spaces show the same marks
   as session rows plus a running spinner. Drag the Space icon or press
   `Alt+ArrowUp`/`Alt+ArrowDown` to reorder; the order persists without switching.
9. The project filter lists every Project in the open Space and starts checked.
   No stored filter shows all; the last checked Project cannot be unchecked and
   its checkbox is disabled. **Show all projects** clears the filter. It changes
   sessions, counts, and New targets: one Project starts New immediately, while
   more open the directory dropdown. A filtered-out session cannot be selected
   or bulk-acted. It is per Space at `clara.projectFilter:<spaceID>`.
10. New-thread empty-draft reuse is scoped to the target Project, so a filtered
    new thread never reuses a draft from a hidden Project.

## Edge cases

- **No Spaces or one Space** — the header still renders and collapses.
- **Filter edge** — the last Project cannot be unchecked; **Show all** clears it;
  removed IDs are pruned, and no matches offers **Show all projects**.
- **Open Space outside the selection** — added automatically; full drops the first.
- **No sessions or search misses** — the list says so and keeps the query.
- **Monitoring or refresh trouble** — the switch, view, and last list stay put.
- **Mailbox signals still loading** — a session awaiting its own signals stays
  hidden until they settle; resolved rows keep rendering. A non-fork child is
  never a mailbox row, so no harness catalog and no failed lookup can admit one.
- **Custom wording is blank** — Clara keeps the current or default noun.

## Out of scope

- Organizing sessions into folders or tags
- Sharing, export, or import
- Historical activity, usage charts, or per-file timelines
- Grouping or hiding orchestration worker sessions in this client

## Known gaps

- The active and archived lists each cap at 50 sessions; older sessions are
  reached through search.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: see the [routing table](../../architecture/overview.md#routing).
- List: `client.session.list({ space, project, search, archived, limit })`; active
  reads 50 and archived pages read 20 with a cursor and **Load more**.
- Mailbox signals load in one batched request per screen: each session's latest
  `user` and `assistant` message plus pending forms, keyed by `time.updated`.
- Section state: `clara.sidebarSections`; Inbox never stores a collapsed state;
  monitor `clara.monitorInbox`; wording `clara.sessionWording`.
- Active Spaces: `clara.activeSpaces` (max five); drag or
  `Alt+ArrowUp`/`Alt+ArrowDown` rewrites the order without changing the open
  Space. Section: `src/components/spaces/active-spaces-section.tsx`. Inactive
  probes read the newest 12 sessions and share the `sessions` invalidation root.
- Project filter: `clara.projectFilter:<spaceID>` holds selected Project IDs, or
  nothing when all are visible. `src/lib/project-filter.ts` normalizes,
  `src/features/spaces/project-filter.ts` toggles and scopes sessions,
  `use-project-filter.ts` prunes stale IDs, and `ProjectFilterPopover` sits beside
  the search. New-thread draft reuse uses `selectDraftScopeSessions` in
  `src/features/sessions/empty-draft.ts`.
- Inbox monitor: `src/features/sessions/inbox-monitor.tsx` and
  `use-inbox-sessions.ts`.
- Unread: `isSessionUnread` honors `time.unread`, then compares `time.idle` with
  `time.viewed`; `useMarkSessionViewed` reports the newest idle watermark,
  clearing the marker. The row menu writes `client.session.update({ unread: true })`.
- Related: [lifecycle](lifecycle.md), [spaces](spaces.md), [activity](activity.md), [chat](../chat/index.md).

</details>
