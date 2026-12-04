---
title: Spaces and projects
description: Manage Clara Spaces, their Projects and Locations, and Project settings.
sidebar_position: 3
---

# Spaces and projects

## Summary

A Clara Space is the container the sidebar and session list work in. People
create Spaces, add Projects, and manage the Space's name and icon plus each
Project's name, icon, color, and startup script. The Space selector keeps up to
five Spaces, and Settings → Spaces carries the All Spaces list and detail.

Spaces are containers, not directories: a Space groups Projects, each Project is
one directory or repository, and each Location is one `(harness, directory)`
pair. A Project can span paired harnesses on different machines. [Space, Project,
and directory scoping](../../architecture/overview.md#space-project-and-directory-scoping)
owns the scoping rules.

## User flow

1. The Space icon beside the sidebar search opens a searchable multi-select
   capped at five Spaces. The sidebar's Spaces section lists them in the order
   added; the open one is highlighted and the others show a primary-session
   attention or running mark. A running delegated sub-agent only adds the
   spinner. Choosing a Space opens its start view. The current Space cannot be removed;
   choosing an unselected Space adds it, and a full selection drops the oldest
   other choice. **New space** sits in the selector, and the settings button
   beside **New session** opens the open Space's detail in Settings → Spaces.
2. **New space** creates an empty container that can exist before any Project.
   **Settings → Spaces** shows one Spaces card; inside it, each non-empty Space
   is a card with its Project summary, last activity, and active and archived
   session counts.
3. A filter icon in the Spaces card header reveals **Show empty spaces** and
   **Show archived spaces**, both off by default.
4. The Space card menu renames the Space, adds a Project, or archives, restores,
   deletes, or removes it.
5. Choosing a card opens its detail inside the Spaces tab. The first card
   carries an **All Spaces** breadcrumb, the avatar and name, session badges,
   the grouped Project rows, and the Space settings fields. A details card below
   lists the ID, timestamps, archive state, and session total.
6. Project rows group each directory across harnesses with the Location label or
   folder name, a VCS chip, the full path, the machine host, and a harness mark
   for each Location. The section syncs every Project and Location; a row removes
   one Location, and removing the last Location removes the Project.
7. Space settings (icon, avatar color) sit in the first card; each Project
   carries its own name, icon, avatar color, and startup script. The detail has
   no session list or new-session button; the sidebar has both.

## Core business rules

1. Space recency comes from Clara's `last_active_at`, which follows the newest
   session update seen for the Space's Projects on any harness. The selector
   lists visible Spaces newest first, and the sidebar keeps up to five chosen
   Spaces in the order they were added.
2. Spaces with zero total sessions are hidden from the selector and the Spaces
   tab by default; a selected Space stays when it becomes empty. The header
   filter reveals empty and archived Spaces and saves the choice on the device.
3. Space and Project names, icons, and startup scripts are stored in Clara and
   shared by every connected client. A Space created in Clara can exist before
   any Project, and harness project lists never create Clara Spaces or Projects.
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
7. Project settings are Clara metadata. The custom icon is a 128×128 PNG data
   URL, the avatar uses one of six colors, and the startup command is stored in
   Clara. Clara merges the harness-discovered favicon from the Location
   snapshot: a custom image wins, then the selected color, then the favicon.
8. Session counts combine every harness and split on the archived timestamp. The
   statistics request is capped and shows `+` at the cap. A Space with an offline
   harness keeps partial counts and stays visible with a partial marker;
   **Counts unavailable** appears only when the whole lookup fails.
9. The harness runs the Location startup script after it creates a new worktree.
   Clara does not create worktrees, so New session does not run it.

## Edge cases

- **No Projects** — New session is disabled and the detail invites a directory.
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

- Clara-hosted Project images beyond the icon override, or arbitrary avatar colors
- Running the Location startup script from Clara
- Creating, switching, or removing worktrees
- Moving sessions between Projects or Spaces

## Known gaps

- The Location startup script is not run by New session because Clara does not
  create worktrees.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: see the [routing table](../../architecture/overview.md#routing);
  `/spaces` redirects into Settings → Spaces, `/s/:spaceId` opens the Space
  start view, and `/settings/spaces/:spaceId` opens its detail.
- Spaces: `client.space.list()` returns Clara containers sorted by
  `last_active_at`; `client.space.create({ name })` creates one without a
  Project, and `client.space.available` lists importable harness projects.
- Projects and Locations:
  `client.space.project.add({ spaceID, harnessID, directory, label?, projectID? })`
  creates or reuses a Project and adds a Location;
  `client.space.project.removeLocation({ spaceID, projectID, locationID })` and
  `client.space.project.location.update({ spaceID, projectID, locationID, ... })`;
  `client.space.sync({ spaceID })` resolves unresolved Locations.
- Space actions: `client.space.archive`, `unarchive`, and `remove({ mode })`
  return per-harness results; `mode: 'disconnect'` removes only Clara state.
- Update: `client.space.update({ spaceID, name?, icon?, commands?, startupScript? })`
  and `client.space.project.update` with the same fields for one Project.
- Icon: 128×128 PNG data URL, inputs over 5 MB or results over 256 KB rejected,
  colors `pink`, `mint`, `orange`, `purple`, `cyan`, and `lime`; startup command
  capped at 4,096 characters.
- Statistics: `client.session.list({ space, limit: 1000 })` counted by
  `time.archived`; `harnesses[]` marks partial counts. Empty Space filter:
  `clara.showEmptySpaces` in local storage.
- Page: `PageShell` with the Space overview, Project rows, Project settings, and Space metadata cards.
- Related: [sessions](index.md), [activity](activity.md), [connection](../connection.md).

</details>
