---
title: Spaces and projects
description: Manage Clara Spaces, their Projects and Locations, and Space settings.
sidebar_position: 3
---

# Spaces and projects

## Summary

A Clara Space is the container the sidebar and session list work in. People
create Spaces, add Projects, and manage the Space's name, icon, avatar color, and
startup script; a Project carries its directory, label, and Locations. The Spaces
section keeps up to five Spaces in a reorderable list, a project filter narrows
the sessions to chosen Projects, and Settings → Spaces carries the All Spaces
list and detail.

Spaces are containers, not directories: a Space groups Projects, each Project is
one directory or repository, and each Location is one `(harness, directory)`
pair. A Project can span paired harnesses on different machines. [Space, Project,
and directory scoping](../../architecture/overview.md#space-project-and-directory-scoping)
owns the scoping rules.

## User flow

1. The Spaces picker sits in the **Spaces** header, to the right of the title, and
   opens a searchable multi-select capped at five Spaces. The header always renders
   and always collapses the list; with no kept Space it shows **No spaces
   selected** and keeps the picker reachable. The section lists kept Spaces in
   their saved order; the open one is highlighted and the others show a
   primary-session attention or running mark. A running delegated sub-agent only adds the
   spinner. Choosing a Space opens its start view. The current Space cannot be
   removed; choosing an unselected Space adds it. At five the selector disables
   the other unchecked Spaces, and opening a Space outside the kept list drops the
   first other Space. Dragging a grip handle reorders the list and the order
   persists without switching the open Space; with a grip focused,
   `Alt+ArrowUp` and `Alt+ArrowDown` move it. **New space** sits in the selector,
   and the settings button beside **New session** opens the open Space's detail
   in Settings → Spaces.
2. The filter icon beside the sidebar search opens a multi-select of every Project
   in the open Space. With no stored filter every Project is visible and checked;
   the last checked Project cannot be unchecked, and **Show all projects** clears
   the filter. The filter is per Space and device-local, and changes the sessions
   in the sidebar, the section counts, and the New targets: one selected Project
   starts New immediately there, while more than one opens the existing
   project/directory dropdown.
3. **New space** creates an empty container that can exist before any Project.
   **Settings → Spaces** shows one Spaces card; inside it, each non-empty Space
   is a card with its Project summary, last activity, and active and archived
   session counts.
4. A filter icon in the Spaces card header reveals **Show empty spaces** and
   **Show archived spaces**, both off by default.
5. The Space card menu renames the Space, adds a Project, or archives, restores,
   deletes, or removes it.
6. Choosing a card opens its detail inside the Spaces tab. The first card
   carries an **All Spaces** breadcrumb, the avatar and name, session badges,
   the grouped Project rows, and the Space settings fields. A details card below
   lists the ID, timestamps, archive state, and session total.
7. Project rows group each directory across harnesses with the Location label or
   folder name, a VCS chip, the full path, the machine host, and a harness mark
   for each Location. The section syncs every Project and Location; a row removes
   one Location, and removing the last Location removes the Project.
8. Space settings (icon, avatar color, startup script) sit in the first card;
   each Project row shows its label, directory, and Locations. The detail has no
   session list or new-session button; the sidebar has both.

## Core business rules

1. Space recency comes from Clara's `last_active_at`, which follows the newest
   session update seen for the Space's Projects on any harness. The selector
   lists visible Spaces newest first, and the sidebar keeps up to five chosen
   Spaces, initially in the order they were added. Dragging a grip handle, or
   pressing `Alt+ArrowUp`/`Alt+ArrowDown` on the focused grip, changes that
   order and persists it without switching the open Space.
2. Spaces with zero total sessions are hidden from the selector and the Spaces
   tab by default; a selected Space stays when it becomes empty. The header
   filter reveals empty and archived Spaces and saves the choice on the device.
3. Space names, icons, avatar colors, and startup scripts are stored in Clara and
   shared by every connected client. A Project's label and directory are stored
   with the Project. A Space created in Clara can exist before any Project, and
   harness project lists never create Clara Spaces or Projects.
4. A Project can be added while its harness is offline. Clara stores the
   directory as an unresolved Location, shows it, and links it through the
   harness location on the next sync. Sync also stores the harness snapshot used
   for VCS, favicon, and sandbox display.
5. Adding a Project takes a harness and a directory. Locations with the same
   canonical path inside a Space collapse into one Project; a different path can
   attach to an existing Project. A Location starts a session only when linked
   and online; removing one drops a Location, and the last removes the Project.
6. Archive, restore, delete, and remove are Space actions. Archive and delete
   signal every linked harness and report the result per harness; an offline or
   unsupported harness never blocks the Clara-side change. **Remove from Clara**
   deletes only the Space, its Projects, and their Locations, leaving harness
   data untouched.
7. Space settings are Clara metadata. The custom icon is a 128×128 PNG data URL,
   the avatar uses one of six colors, and the startup command is stored on the
   Space. Clara merges the harness-discovered favicon from the Location snapshot:
   a custom image wins, then the selected color, then the favicon. A Project's
   label is set when adding the Project or Location; the API supports updating it
   but the web UI does not expose an inline Project rename.
8. Session counts combine every harness and split on the archived timestamp. The
   statistics request is capped and shows `+` at the cap. A Space with an offline
   harness keeps partial counts and stays visible with a partial marker;
   **Counts unavailable** appears only when the whole lookup fails.
9. The Space stores a startup script setting. Clara does not execute it, and the
   adapter protocol has no current path that consumes it; New session does not
   run it because Clara does not create worktrees.
10. The project filter sits beside the sidebar search and lists every Project in
    the open Space. With no stored filter every Project is visible and checked;
    the last checked Project cannot be unchecked and its checkbox is disabled.
    **Show all projects** clears the filter. It changes the sessions in the
    sidebar, the section counts, and the New targets: one selected Project starts
    New immediately there (the usual harness and model confirmation still applies
    when that Project has several startable Locations and no clear default), while
    more than one opens the existing project/directory dropdown. A filtered-out
    session cannot be selected or bulk-acted. The filter is per Space and stored
    on the device at `clara.projectFilter:<spaceID>`.
11. New-thread empty-draft reuse is scoped to the target Project, so a filtered
    new thread cannot reuse a draft from a hidden Project.

## Edge cases

- **No Projects** — New session is disabled and the detail invites a directory.
- **No kept Spaces** — the Spaces header still renders with the **No spaces
  selected** line, and its picker stays reachable.
- **One kept Space** — the header still renders and still collapses the list.
- **Last checked Project** — its checkbox is disabled and the toggle is a
  no-op; **Show all projects** clears the filter.
- **Filter hides every matching session** — the list offers **Show all projects**.
- **Filtered Project removed** — its stale ID is pruned; an empty filter shows
  every remaining Project.
- **One filtered Project** — New starts there immediately.
- **Several filtered Projects** — New opens the project/directory dropdown.
- **Project harness is offline** — adding still succeeds with an unresolved
  Location; a later sync fills in the canonical path and harness records.
- **Harness archives the harness project** — Clara ignores it; only **Archive
  space** hides the container.
- **Rename fails** — the dialog reports the error and the old name stays.
- **Icon cannot be read or is too large** — the card reports the problem and
  keeps the previous icon; a failed save restores the stored icon.
- **Color and discovered favicon** — the color avatar wins in Clara; choosing
  **Default** reveals the favicon again.
- **Startup script save fails** — the input keeps the text and a toast reports
  the failure.
- **Space metadata changes on another client** — the `space.updated` event
  refreshes the page and every avatar.
- **Every Space is empty** — the Spaces tab shows a filter-aware empty state
  with a **Show empty spaces** action.
- **Space removed from the server** — the detail links back to Spaces.

## Out of scope

- Clara-hosted Space images beyond the icon override, or arbitrary avatar colors
- Running the Space startup script from Clara, or creating, switching, or removing worktrees
- Moving sessions between Projects or Spaces

## Known gaps

- The Space startup script is stored only. Clara and the adapter protocol do not
  consume it yet; running it from the Location's harness remains unimplemented.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: see the [routing table](../../architecture/overview.md#routing);
  `/spaces` redirects to Settings → Spaces, and `/settings/spaces/:spaceId` is the detail.
- Spaces: `client.space.list()` returns containers sorted by `last_active_at`;
  `client.space.create({ name })` creates one without a Project, and `client.space.available` lists importable harness projects.
- Projects and Locations:
  `client.space.project.add({ spaceID, harnessID, directory, label?, projectID? })`
  creates or reuses a Project and adds a Location; `removeLocation` and
  `location.update` edit it, and `client.space.sync({ spaceID })` resolves Locations.
- Space actions: `client.space.archive`, `unarchive`, and `remove({ mode })`
  return per-harness results; `mode: 'disconnect'` removes only Clara state.
- Update: `client.space.update({ spaceID, name?, icon?, startupScript?, defaultProjectID? })`
  sets container metadata; `client.space.project.update({ spaceID, projectID, name?, defaultLocationID? })`
  sets a Project label or default Location. The web UI has no inline Project rename.
- Icon: 128×128 PNG data URL, inputs over 5 MB or results over 256 KB rejected,
  colors `pink`, `mint`, `orange`, `purple`, `cyan`, and `lime`; startup command
  capped at 4,096 characters.
- Statistics: `client.session.list({ space, limit: 1000 })` counted by `time.archived`;
  `harnesses[]` marks partial counts; empty Space filter: `clara.showEmptySpaces`.
- Sidebar Spaces: `clara.activeSpaces` holds the kept Space IDs; dragging a grip
  or `Alt+ArrowUp`/`Alt+ArrowDown` on it rewrites the order in
  `src/components/spaces/active-spaces-section.tsx` without changing the open
  Space.
- Project filter: `clara.projectFilter:<spaceID>` holds the selected Project IDs,
  or nothing when every Project is visible. `src/lib/project-filter.ts` owns
  normalization; `src/features/spaces/project-filter.ts` toggles and scopes
  sessions; `use-project-filter.ts` prunes IDs when the Space's Projects change;
  `src/components/layout/project-filter-popover.tsx` renders the list beside the
  search. New-thread draft reuse is scoped by `selectDraftScopeSessions` in
  `src/features/sessions/empty-draft.ts`.
- Page: `PageShell` with the Space overview, Project rows, Space settings, and metadata; related: [sessions](index.md), [activity](activity.md), [connection](../connection.md).

</details>
