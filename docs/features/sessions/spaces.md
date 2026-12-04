---
title: Spaces and projects
description: Manage Clara Spaces, their Projects and Locations, and Space settings.
sidebar_position: 3
---

# Spaces and projects

## Summary

A Clara Space is the container the sidebar and session list work in. People
create Spaces, add Projects, and manage its name, icon, avatar color, and startup
script; a Project carries its directory, label, and Locations. The Spaces section
keeps up to five reorderable Spaces, a filter narrows sessions, and Settings →
Spaces carries the full list and detail.

Spaces are containers, not directories: a Space groups Projects, each Project is
one directory, and each Location is one `(harness, directory)` pair. A Project can
span harnesses. [Space, Project, and directory
scoping](../../architecture/overview.md#space-project-and-directory-scoping) owns
the rules.

## User flow

1. The Spaces picker in the **Spaces** header opens a searchable multi-select
   capped at five. The header always renders and collapses; with no kept Space it
   shows **No spaces selected** and keeps the picker reachable. The list uses
   saved order, marking the open Space and the others' attention or running
   state. Choosing one opens its start view. The current Space cannot be removed;
   at five the selector disables other rows. Drag the Space icon or press
   `Alt+ArrowUp`/`Alt+ArrowDown` to reorder without switching. **New space** sits
   in the selector.
2. The filter icon beside the search lists every Project in the open Space. No
   stored filter shows all and checks all; the last checked Project cannot be
   unchecked, and **Show all projects** clears the filter. It is per Space and
   device-local, and changes sessions, counts, and New targets: one Project
   starts New immediately, while more open the directory dropdown.
3. **New space** creates an empty container. **Settings → Spaces** shows each
   non-empty Space as a card with its Project summary, last activity, and session
   counts; a header filter reveals empty and archived Spaces. The card menu
   renames, adds a Project, archives, restores, deletes, or removes the Space.
4. A card opens its detail: **All Spaces** breadcrumb, avatar, session badges,
   grouped Project rows, Space settings, and a details card.
5. Project rows group each directory across harnesses with the Location label,
   VCS chip, path, machine host, and a harness mark per Location. A row removes
   one Location; removing the last removes the Project.
6. Space settings (icon, color, startup script) sit in the first card.

## Core business rules

1. Space recency comes from Clara's `last_active_at`, following the newest
   session update seen for the Space's Projects. The selector lists visible
   Spaces newest first; the sidebar keeps up to five chosen Spaces, initially in
   added order. Dragging the Space icon or `Alt+ArrowUp`/`Alt+ArrowDown` changes
   and persists that order without switching the open Space.
2. Spaces with zero total sessions are hidden from the selector and Spaces tab by
   default; a selected Space stays when it becomes empty. The header filter
   reveals empty and archived Spaces and saves the choice on the device.
3. Space names, icons, avatar colors, and startup scripts are stored in Clara and
   shared by every client; a Project's label and directory live with the Project.
   The web UI sets a Project's label when adding it but has no inline rename. A
   Space can exist before any Project, and harness project lists never create
   Clara Spaces or Projects.
4. A Project can be added while its harness is offline. Clara stores the directory
   as an unresolved Location, shows it, and links it through the harness location
   on the next sync. Sync also stores the harness snapshot for VCS, favicon, and
   sandbox display.
5. Adding a Project takes a harness and a directory. Locations with the same
   canonical path inside a Space collapse into one Project; a different path can
   attach to an existing Project. A Location starts a session only when linked
   and online; removing one drops a Location, and the last removes the Project.
6. Archive, restore, delete, and remove are Space actions. Archive and delete
   signal every linked harness and report per-harness results; an offline or
   unsupported harness never blocks the Clara-side change. **Remove from Clara**
   deletes only the Space, its Projects, and their Locations, leaving harness
   data untouched.
7. Space settings are Clara metadata: a 128×128 PNG icon data URL, one of six
   avatar colors, and a startup command. Clara merges the harness snapshot
   favicon with custom image, then color, then favicon. Session counts combine
   every harness by archived timestamp; the statistics request is capped and
   shows `+`, and an offline harness keeps partial counts.
8. The project filter sits beside the search and lists every Project in the open
   Space. No stored filter shows all and checks all; the last checked Project
   cannot be unchecked and its checkbox is disabled. **Show all projects** clears
   it. It changes sessions, counts, and New targets: one Project starts New
   immediately (with the usual harness/model confirmation when several Locations
   are startable), while more open the directory dropdown. A filtered-out session
   cannot be selected or bulk-acted. It is per Space at
   `clara.projectFilter:<spaceID>`.
9. New-thread empty-draft reuse is scoped to the target Project, so a filtered
   new thread cannot reuse a draft from a hidden Project.

## Edge cases

- **No Projects** — New session is disabled and the detail invites a directory.
- **No kept Spaces or one Space** — the header renders, collapses, and keeps the picker reachable.
- **Filter edge** — the last Project cannot be unchecked; **Show all** clears it and prunes IDs.
- **Offline or archived harness** — adding still works unresolved; only **Archive space** hides it.
- **Rename, icon, color, startup, or metadata failure** — the dialog reports it and keeps the old value.
- **Every Space is empty** — the tab shows a filter-aware empty state.
- **Space removed** — the detail links back to Spaces.

## Out of scope

- Clara-hosted Space images beyond the icon override, or arbitrary avatar colors
- Running the Space startup script, or creating, switching, or removing worktrees
- Moving sessions between Projects or Spaces

## Known gaps

- The startup script is stored only; Clara and the adapter protocol do not consume it.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: see the [routing table](../../architecture/overview.md#routing);
  `/spaces` redirects to Settings → Spaces, and `/settings/spaces/:spaceId` is the detail.
- Spaces: `client.space.list()` returns containers sorted by `last_active_at`;
  `client.space.create({ name })` creates one without a Project, and
  `client.space.available` lists importable harness projects.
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
  `harnesses[]` marks partial counts; empty filter: `clara.showEmptySpaces`.
- Sidebar Spaces: `clara.activeSpaces` holds kept IDs; drag or
  `Alt+ArrowUp`/`Alt+ArrowDown` rewrites the order in
  `src/components/spaces/active-spaces-section.tsx`.
- Project filter: `clara.projectFilter:<spaceID>` holds selected Project IDs, or
  nothing when all are visible. `src/lib/project-filter.ts` normalizes;
  `src/features/spaces/project-filter.ts` toggles and scopes sessions;
  `use-project-filter.ts` prunes IDs; `project-filter-popover.tsx` renders it.
  Draft reuse is scoped by `selectDraftScopeSessions` in
  `src/features/sessions/empty-draft.ts`.
- Page: `PageShell` with the overview, Project rows, settings, and metadata;
  related: [sessions](index.md), [activity](activity.md), [connection](../connection.md).

</details>
