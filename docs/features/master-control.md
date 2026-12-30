# Master Control

## Summary

Master Control is the app-wide command panel. It opens a thread from its ID, whichever Space holds
it, and reaches the main destinations without the sidebar.

## User flow

1. Press `ctrl+p` (`Command+P` on a Mac), or choose the command icon in the sidebar's
   bottom icon row between Running and Panel. On a phone the same icon sits in the
   navigation drawer.
2. Type to filter the list, use the arrow keys to move, and press Enter to run a command.
3. Choose **Find thread…** to open the ID view with its field focused.
4. Paste a thread ID or a Clara thread link and press Enter. The thread opens in its own Space and
   Master Control closes.
5. Or paste the ID or link into the first search field and choose **Open thread**.
6. Choose a **Go to** entry for Cases, Running, Panel, Lab, or Settings, or switch between light
   and dark mode. On a full-window screen, **Chat** comes first and returns to the conversation.
7. Press Escape, or the shortcut again, to close it. **Back** returns from the ID view to the list.

## Core business rules

1. It is available on every connected screen, and the shortcut works from text fields. It replaces
   the browser's print shortcut.
2. It never stacks on an open dialog, sheet, menu, select, or popover. There the key does nothing.
3. Find thread accepts the hub's public thread ID, not a harness's own session ID. The hub resolves
   it across every Space and harness, including archived, sub-agent, and saved threads.
4. Closing Master Control or going back drops a pending lookup, so a late reply never navigates.
5. Destinations follow the sidebar's rules: Lab appears only in the desktop app with a reachable
   engine.
6. **Chat** appears only on full-window screens. It returns to the thread or Space view the person
   came from, or to the session's remembered chat route, including the last open thread,
   when that is unknown.
7. On phones it sits in the navigation drawer's bottom icon row, below the status bar or
   Dynamic Island. Opening it from the drawer closes the drawer. Full-window screens have
   no sidebar, so the shortcut is the only way to open it there.

## Edge cases

- **Unknown thread ID** — an inline error appears and the text stays for editing.
- **Thread without a Space** — it has no route, so the view explains that instead of opening it.
- **Harness offline** — a thread with saved history still opens; otherwise the hub's error shows.
- **Lookup in progress** — a second submit is ignored and the field is read-only.
- **Uppercase ID or surrounding spaces** — both are normalized before the lookup.
- **Opened from a full-window screen** — moving to another one keeps the thread to return to.

## Out of scope

- Thread-specific commands such as compact, fork, or the model picker
- Searching threads by title; use the sidebar search
- Harness session IDs
- Custom commands or keybindings

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Lookup: `GET /v1/threads/:threadID`, then `/s/:spaceId/t/:threadId`
- Logic: `src/features/master-control/*`
- UI: `src/components/master-control/*`, trigger in `src/components/layout/sidebar.tsx`,
  host mounted by `src/components/layout/app-header.tsx`
- Related: [shortcuts](shortcuts.md), [threads](threads/index.md)

</details>
