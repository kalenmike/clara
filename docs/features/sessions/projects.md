---
title: Projects and workspaces
description: Manage Clara projects, their workspaces, and project settings.
sidebar_position: 3
---

# Projects and workspaces

## Summary

A Clara project is the container the sidebar and session list work in. People
create projects, link one or more workspaces on paired harnesses, and manage the
project's name, icon, color, and startup script from Clara. The project selector
keeps up to five projects in the sidebar, and the All projects list and project
detail in Settings → Projects carry the management actions.

Clara projects are containers, not directories: each workspace links one
`(harness, directory)` pair, and a project can span any number of paired
harnesses on different machines. [Project and directory
scoping](../../architecture/overview.md#project-and-directory-scoping) owns the
scoping rules.

## User flow

1. The project icon beside the sidebar search opens a searchable multi-select
   capped at five projects. The sidebar's Projects section lists the chosen
   projects in the order they were added; the open one is highlighted and the
   others show a primary-session attention or running mark. A running delegated
   sub-agent only adds the spinner. Choosing a project opens its start view. The
   current project cannot be removed from the selector; choosing a project that
   is not yet selected adds it, and a full selection drops the oldest other
   choice. **New project** sits in the selector, and the settings button beside
   **New session** on the start view opens the open project's detail in Settings → Projects.
2. **New project** creates an empty container that can exist before any
   workspace. **Settings → Projects** shows one Projects card; inside it, each
   non-empty project is a card with its workspace summary, last activity, and
   active and archived session counts.
3. A filter icon in the Projects card header reveals **Show empty projects** and
   **Show archived projects**, both off by default.
4. The project card menu renames the project, adds a workspace, or archives,
   restores, deletes, or removes it.
5. Choosing a card opens its detail inside the Projects tab. The first card
   carries an **All Projects** breadcrumb, the avatar and name, session badges,
   the grouped workspace rows, and the project settings fields. A details card
   below lists the ID, timestamps, archive state, and session total.
6. Workspace rows group one directory across harnesses with the label or folder
   name, a VCS chip, the full path, the machine host, and a harness mark for each
   adapter. The section syncs every workspace; a row removes one harness link.
7. Project settings (icon, avatar color, startup script) sit in the first card.
   The detail has no session list or new-session button; the sidebar has both.

## Core business rules

1. Project recency comes from Clara's `last_active_at`, which follows the newest
   session update seen for the project on any harness. The selector lists visible
   projects newest first, and the sidebar keeps up to five chosen projects in the
   order they were added.
2. Projects with zero total sessions are hidden from the selector and the
   Projects tab by default; a project that is already selected stays in the
   sidebar when it becomes empty. The header filter reveals empty and archived
   projects and saves the choice on the device. The Projects tab lists every
   non-archived project unless the archive filter asks for more.
3. Project names, icons, and startup scripts are stored in Clara and shared by
   every connected client. A project created in Clara can exist before any
   workspace, and harness project lists never create Clara projects.
4. A workspace can be added while its harness is offline. Clara stores the
   directory, shows it as unresolved, and links it through the harness location
   on the next sync. Sync also stores the harness snapshot used for VCS, favicon,
   and sandbox display.
5. Workspace rows group each directory across harnesses with the label or folder
   name, VCS chip, full path, machine host, and harness marks. A workspace starts
   a session only when linked and online; removing a row entry drops one link.
6. Archive, restore, delete, and remove are container actions. Archive and delete
   signal every linked harness and report the result per harness; an offline or
   unsupported harness never blocks the Clara-side change. **Remove from Clara**
   deletes only the container and its workspace links, leaving harness data
   untouched.
7. Project settings are Clara metadata. The custom icon is a 128×128 PNG data
   URL, the avatar uses one of six colors, and the startup command is stored in
   Clara. Clara merges the harness-discovered favicon from the workspace
   snapshot: a custom image wins, then the selected color, then the favicon.
8. Session counts combine every harness and split on the archived timestamp. The
   statistics request is capped and shows `+` at the cap. A project with an
   offline harness keeps partial counts and stays visible with a partial marker;
   **Counts unavailable** appears only when the whole lookup fails.
9. The harness runs the workspace startup script after it creates a new worktree.
   Clara does not create worktrees, so New session does not run it.

## Edge cases

- **No workspaces** — New session is disabled and the detail invites a directory.
- **Workspace harness is offline** — adding still succeeds with an unresolved
  link; a later sync fills in the canonical path and harness records.
- **Harness archives its own project** — Clara ignores it; only **Archive
  project** hides the container.
- **Rename fails** — the dialog reports the error and the old name stays.
- **Icon cannot be read or is too large** — the card reports the problem and
  keeps the previous icon; a failed save restores the stored icon.
- **Color and discovered favicon** — the color avatar wins in Clara; choosing
  **Default** reveals the favicon again.
- **Startup script save fails** — the input keeps the text and a toast reports
  the failure.
- **Project metadata changes on another client** — the `project.updated` event
  refreshes the page and every avatar.
- **Every project is empty** — the Projects tab shows a filter-aware empty state
  with a **Show empty projects** action.
- **Project removed from the server** — the detail links back to Projects.

## Out of scope

- Clara-hosted project images beyond the icon override, or arbitrary avatar
  colors
- Running the workspace startup script from Clara
- Creating, switching, or removing worktrees
- Moving sessions between projects

## Known gaps

- The workspace startup script set in the project detail is not run by New
  session because Clara does not create worktrees.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: see the [routing table](../../architecture/overview.md#routing);
  `/projects` redirects into Settings → Projects, and `/p/:projectId` opens the
  project start view.
- Projects: `client.project.list()` returns Clara containers sorted by
  `last_active_at`; `client.project.create({ name })` creates one without a
  directory.
- Workspaces: `client.project.workspace.add({ harnessID, directory, label? })`
  and `client.project.sync({ projectID })`.
- Project actions: `client.project.archive`, `unarchive`, and
  `remove({ mode })` return per-harness results; `mode: 'disconnect'` removes
  only Clara state.
- Update: `client.project.update({ projectID, name?, icon?, commands?, startupScript? })`.
- Icon: 128×128 PNG data URL, inputs over 5 MB or results over 256 KB rejected,
  colors `pink`, `mint`, `orange`, `purple`, `cyan`, and `lime`; startup command
  capped at 4,096 characters.
- Statistics: `client.session.list({ project, limit: 1000 })` counted by
  `time.archived`; `harnesses[]` marks partial counts.
- Page: `PageShell` with `ProjectOverviewCard`, `WorkspaceRow`,
  `ProjectSettingsFields`, and `ProjectMetaCard`.
- Empty project filter: `clara.showEmptyProjects` in local storage.
- Related: [sessions](index.md), [activity](activity.md),
  [connection](../connection.md).

</details>
