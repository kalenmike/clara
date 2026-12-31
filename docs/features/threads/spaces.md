---
title: Spaces and projects
description: Manage Clara Spaces, their Projects and Locations, and Space settings.
sidebar_position: 3
---

# Spaces and projects

## Summary

A Clara Space is the container the sidebar and thread list work in. People
create Spaces, add Projects, and manage its name, icon, avatar color, and startup
script; a Project carries its directory, label, and Locations. The Spaces section
keeps up to five reorderable Spaces, a thread filter dialog narrows threads, and
Settings → Spaces carries the full list and detail.

Spaces are containers, not directories: a Space lists the Devices it uses, each
Device holds Projects, and each Location is one `(harness, directory)` pair. A
Project can span Devices and harnesses. [Space, Project, and directory
scoping](../../architecture/overview.md#space-project-and-directory-scoping) owns
the rules.

## User flow

1. The Spaces picker in the **Spaces** header opens a searchable multi-select
   capped at five. The header always renders and collapses; with no kept Space it
   shows **No spaces selected** and keeps the picker reachable. The list uses
   saved order, marking the open Space and giving the others one thread status
   mark. Choosing one opens its start view. The current Space cannot be removed;
   at five other rows disable. Drag the icon or press `Alt+ArrowUp`/`Alt+ArrowDown`
   to reorder without switching. `Alt+1` through `Alt+5` open a saved-order slot.
   **New space** sits in the selector.
2. The filter button beside the search opens the open Space's **Thread filter**
   dialog for custom conditions; rule 8 owns its behavior.
3. **New space** creates an empty container. **Settings → Spaces** shows every
   active Space as a card with its Project summary, last activity, and thread
   counts; a header filter reveals archived Spaces. The card menu renames, adds
   a Project, archives, restores, deletes, or removes the Space.
4. A card opens its detail: **All Spaces** breadcrumb, avatar with an icon edit
   button, thread counts, grouped Project rows, and a details card.
5. **Devices and projects** lists each Device of the Space with its type, state,
   and harness marks, then its Projects with their paths. A link mark names the
   other Devices that hold a Project and highlights those rows. **Add device**
   lists the other paired Devices. A row's menu offers **Rename**, **Make Space
   default**, **Use this device by default**, **Relink folder**, **Move to another Space**, removal from the Device or from Clara, and **Delete project and threads**. A folder that is gone shows **Folder missing** and a **Relink** button.
6. The header icon edit opens image and color settings; the startup script ends the card.

## Core business rules

1. Space recency is `last_active_at`, the newest thread update seen for the
   Space's Projects. The selector lists visible Spaces newest first; the sidebar
   keeps up to five chosen Spaces in added order. Drag or use
   `Alt+ArrowUp`/`Alt+ArrowDown` to change and persist that order without
   switching. `Alt+1` through `Alt+5` read it and open the matching Space.
   The **Spaces** category in [sync](../sync.md) can share that list.
2. Every active Space stays visible in the selector and Spaces tab, including one
   with no threads yet. Archive hides a Space until the archived filter reveals
   it; the filter is saved on the device.
3. Space names, icons, avatar colors, and startup scripts are Clara metadata;
   a Project's label and directory live with the Project. A Space can exist
   before any Project, and harness project lists never create Spaces or Projects.
   A Project shows its custom name, then a Location label, then its folder;
   clearing the name restores the fallback.
4. A Project can be added while its harness is offline. Clara stores an
   unresolved Location and links it on the next sync, which also stores the
   harness snapshot for VCS, favicon, and sandbox display.
5. Adding a Project takes a Device already in the Space and a folder, and binds
   every harness there that can open it. The same folder on the same Device is
   always one Project; the same path on two Devices is two. **Browse** in **Add project** and
   **Relink folder** swaps the form for a folder picker (never a second dialog) through any online harness that supports it, with canonical path, Up, Home, folders-only list, loading/error/retry, truncated, and empty states;
   **New folder** creates nested relative paths in one action. **Cancel** becomes **Back**, and Back, Escape, and a backdrop click return to the form with fields preserved; **Use this folder** fills the folder without submitting, and the close button closes the dialog.
   Hidden folders start hidden each time and are not remembered; an eye/eye-slash toolbar button shows them, with a hidden-only state. The editable path accepts an absolute path, `~`, `~/…`, `..`, `../…`, or `./…` on Enter or **Go** (blank or `~` goes home); a bad path
   stays in the field with its error and **Retry**, and **Use this folder** waits until typed changes are opened. Folders the Device's harnesses already know are offered, and an offline Device keeps manual entry. A folder can join any number of Spaces.
   **Copies of one repository** are found by remote, on any Device. Clara always
   asks before merging, when a folder is added and when existing Projects turn
   out to match. The prompt says what is combined, when to keep copies separate,
   and that merging cannot be undone. **Keep separate** is remembered.
   **Relink folder** points a Project at a moved folder on one Device. Threads,
   history, and settings stay, and another repository needs confirmation.
6. Archive, restore, delete, and remove are Space actions. Archive and delete
   signal every linked harness and report per-harness results; an offline or
   unsupported harness never blocks the Clara change. A harness project linked
   from another Space is shared work and is left untouched, and **Remove from
   Clara** deletes only the Space, its Projects, and their Locations.
   **Project removal** has two modes. **Remove from Clara** unlinks the Project
   and deletes its Cases; harness threads and retained history stay. **Delete
   project and threads** also erases the Project's retained history, hub thread
   records, and Cases for every harness, whether or not the adapter can delete,
   and asks harnesses with `projects.delete` to delete their own threads. An
   offline or unsupported harness keeps its own copy and is reported. Threads of
   a harness project another Clara Project links are left alone, and a
   `global` record is never deleted: only the Project's own threads in it are.
   Neither mode touches files on disk.
   **Move to another Space** carries a Project's Cases, threads, retained history, and folders to another active Space and leaves the first. A Project there with the same folder on the same Device absorbs it, keeping its own name, after a warning that this cannot be undone; another clone only gets the merge suggestion. When the target holds the folders or harness records in other Projects, the move is refused and nothing changes. A folder can still be added to several Spaces: they share threads through the harness project, and each keeps its own Cases.
7. Space settings are Clara metadata: a 128×128 PNG icon data URL, one of six
   avatar colors, and a startup command. Clara merges the harness snapshot
   favicon with custom image, then color, then favicon. Thread counts combine
   every harness by archived timestamp; the statistics request is capped and
   shows `+`, and an offline harness keeps partial counts.
8. The filter button beside the search opens one custom **Thread filter** dialog per Space: a root group matches all or any of one or more groups, each group matches all or any of its conditions, and groups contain conditions, not nested groups, in this phase though the stored expression is recursive for later nesting. A condition selects a field, an operator, and where needed values; Project, Harness, and Device use **is one of**/**is not one of**, Case uses **is any of**/**is none of**/**has a Case**/**has no Case** and reads the thread's recorded Case when available, and Device choices use the Space's current devices.
   Edits stay a draft: **Apply filter** applies them, **Cancel** discards them, and **Clear filter** removes the filter; the dialog also holds **Group by project**. An active filter marks the button and shows a compact **Filter active** summary above the sections with **Edit** and **Clear**; a filtered-empty list offers **Show all threads**, which clears the filter. It applies to loaded active and archived thread rows, section counts, and bulk-action scope, never to where a new thread starts, and a filtered-out thread cannot be selected or bulk-acted.
   It is stored per Space on the device at `clara.threadFilter.v1:<spaceID>`; a legacy `clara.projectFilter:<spaceID>` migrates to a Project **is one of** condition for its selected Projects. Pinning filters or adding sidebar shortcuts is not part of this phase.
9. New reopens this browser's empty draft only in the target Project and folder; an empty draft elsewhere is replaced.

## Edge cases

- **No Projects** — New thread is disabled and the detail asks for a Device, then a folder.
- **No kept Spaces or one Space** — the header renders, collapses, and keeps the picker reachable.
- **Filter edge** — **Clear filter** removes the active filter; a filtered-empty list offers **Show all threads**, which clears it too. Device choices follow the Space's current devices, Case filtering uses each thread's recorded Case when available, and the old project filter migrates to a Project **is one of** condition.
- **Offline or re-keyed harness** — adding works unresolved, scoped lists re-resolve the Location, and only **Archive space** hides it.
- **Relink fails** — the Device must be online and every harness there must open the new folder; otherwise nothing changes. It moves no files.
- **Device removed** — its folders are unlinked; a Project on no other Device leaves the Space with its Cases, and the confirmation names it.
- **Saved history cannot be erased yet** — the delete reports it, and the hub finishes from its tombstone on the next start.
- **Rename, icon, color, startup, or metadata failure** — the dialog reports it and keeps the old value.
- **Every Space is empty, or one was removed** — the tab offers **New space** or **Show archived**; the detail links back.

## Out of scope

- Clara-hosted Space images beyond the icon override, or arbitrary avatar colors
- Moving single threads or Cases between Projects or Spaces, limiting a shared folder's threads to one Space, running the Space startup script, or creating, switching, or removing worktrees

## Known gaps

- An SSH host alias (`git@github-work:`) does not match its real host, and older adapters report no repository; choose the Project when adding.
- The startup script is stored only; Clara and the adapter protocol do not consume it.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Routes: see the [routing table](../../architecture/overview.md#routing); `/spaces` redirects to Settings → Spaces, and `/settings/spaces/:spaceId` is the detail.
- Spaces: `client.space.list()` returns containers sorted by `last_active_at`; `client.space.create({ name })` creates one without a Project; `client.space.available` lists harness projects not yet linked in the target Space, including one linked from another Space.
- Projects and Locations: `client.space.device.add/remove({ spaceID, hostID })` sets the Devices; `client.space.project.add({ spaceID, hostID, directory, label?, projectID?, separate? })` adds a folder, and `merge`, `move({ spaceID, projectID, targetSpaceID })`, `relink`, and `removeDevice` act on a Project; `removeLocation` and `location.update` edit it, and `client.space.sync({ spaceID })` resolves Locations. A second Space gets an independent Project, Location, and `harness_project_links` row.
- Folder picker: `GET /v1/directories?harnessID=&path=` defaults to the adapter user's home and returns canonical folders capped at 500 with `truncated`; `POST /v1/directories` (`{ harnessID, parent, path }`) creates nested relative paths recursively and returns `already_exists` when the final target exists. Both forward to the adapter's `/directories`, gated on `directories.list` / `directories.create` (`409 unsupported`); the client calls `client.directory.list({ harnessID, path? })` and `client.directory.create({ harnessID, parent, path })`.
- Space actions: `client.space.archive`, `unarchive`, and `remove({ mode })` return
  per-harness results; `mode: 'disconnect'` removes only Clara state. Harness projects
  linked from another Space are skipped so the other Space keeps its work.
- Update: `client.space.update(...)` sets container metadata; `client.space.project.update(...)` sets a Project's custom name (blank clears it) or default Location; `client.space.project.location.update(...)` sets a Location's label or directory and relinks it.
- Project removal: `client.space.project.remove({ spaceID, projectID, mode })` returns per-harness results and `history: { cleared, failed }`. `mode` defaults to `disconnect`; `propagate` also erases threads and retained history.
- Icon: 128×128 PNG data URL, inputs over 5 MB or results over 256 KB rejected, colors `pink`, `mint`, `orange`, `purple`, `cyan`, and `lime`; startup command capped at 4,096 characters.
- Statistics: `client.thread.list({ space, limit: 1000 })` counted by `time.archived`; `harnesses[]` marks partial counts. Only archived Spaces are filtered (`clara.showArchivedSpaces`).
- Sidebar Spaces: `clara.activeSpaces` holds kept IDs; drag or `Alt+ArrowUp`/`Alt+ArrowDown` rewrites the order in `src/components/spaces/active-spaces-section.tsx`; `Alt+1`..`Alt+5` open it.
- Thread filter: `clara.threadFilter.v1:<spaceID>` holds the per-Space filter expression, or nothing when no filter is active. The stored expression is recursive for later nesting while the phase-one builder allows groups of conditions only; the dialog keeps edits as a draft until **Apply filter**, discards on **Cancel**, and removes on **Clear filter**. A legacy `clara.projectFilter:<spaceID>` migrates to a Project **is one of** condition for its selected Projects. Device choices use the Space's current devices and Case conditions use each thread's recorded Case when available. Draft reuse is scoped by `selectDraftScopeThreads` in `src/features/threads/empty-draft.ts`.
- Page: `PageShell` with the overview, Project rows, settings, and metadata; related: [threads](index.md), [activity](activity.md), [connection](../connection.md).

</details>
