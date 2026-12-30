---
title: Shortcuts
description: The leader key, direct keys, and sidebar selection.
sidebar_position: 10
---

# Shortcuts

Clara follows the OpenCode keyboard model. Shortcuts do not fire while you are
typing in a text field, except where noted. The leader chord is global and works
inside text fields too.

## The leader key

Press `ctrl+shift+x` (`command+shift+x` on a Mac) anywhere while Clara has focus,
including inside the composer and other text fields. A panel at the
bottom center of the screen lists the available next keys in columns, with a short
name beside each. It stays open until you run a shortcut or press Escape; a key that
is not listed does nothing. While it is open, letters you type go to the panel, not
the message box. Pressing a branch key switches the
panel to that level; pressing an action key runs it and closes the panel. The hint
panel does not take focus or block clicks, and it leaves `ctrl+x` cut unchanged.

| Key     | Action                                              |
| ------- | --------------------------------------------------- |
| `n`     | New thread and focus its composer tab               |
| `l`     | Focus the thread list in the sidebar                |
| `b`     | Show or hide the left sidebar                       |
| `p`     | Open or close the right panel                       |
| `s`     | Open the right panel on Info and expand Thread info |
| `f`     | Open the Files tab on its tree                      |
| `g`     | Open Files and expand Git                           |
| `` ` `` | Open Activity and expand Tool Calls                 |
| `m`     | Model picker (restores the composer)                |
| `a`     | Mode and agent settings (restores the composer)     |
| `c`     | Compact the context                                 |
| `y`     | Copy the last reply                                 |
| `h`     | Fold or open every message                          |
| `t`     | Toggle light and dark mode                          |

Turn off **Show shortcut hints** in **Settings → Shortcuts** if you prefer the leader
to run without showing the panel. It then expires silently after two seconds, and an
unknown key resets it.

## Direct keys

| Key                             | Action                                             |
| ------------------------------- | -------------------------------------------------- |
| `Tab`                           | Stage the next Plan/Act mode                       |
| `Ctrl+F` / `Command+F`          | Find in thread, or in the open file                |
| `Ctrl+P` / `Command+P`          | Open or close Master Control                       |
| `ctrl+t`                        | Stage the current model's next variant             |
| `Escape`                        | Close a menu or dialog, or cancel a part selection |
| `Shift+Enter`                   | New line in the composer                           |
| `Shift+Enter` on a thread row   | Extend a selection from the anchor                 |
| `Alt+1` … `Alt+5`               | Open the Space in that sidebar slot                |
| `Alt+ArrowUp` / `Alt+ArrowDown` | Move the focused Space up or down                  |
| `Delete` / `Backspace`          | Delete selected threads after confirmation         |

Mode and variant keys inside the composer stage a choice for the next send. Press
`Enter` with an empty message to apply only the mode. Escape closes an open menu or dialog, then
cancels a part selection. It does not interrupt a run; use the stop button in
the thread header.

`Alt+1` through `Alt+5` follow the order of the Spaces section, so reordering
Spaces changes which slot each number opens. They work from the composer and
wait while a dialog or menu is open.

The browser may intercept combinations such as `ctrl+t` or `Alt+1..5` depending on
platform and focus. The leader chord does not collide with a browser default.

The open conversation owns `Ctrl+F` (or `Command+F` on a Mac), and an open source
file in the viewer owns it while the file replaces the conversation. It works while
the composer has focus and pressing it again refocuses and selects the existing
query. It yields to open dialogs, the terminal, and menus or other overlays, and
outside a conversation or open file it leaves your browser's own Find. See
[Find in a thread](chat.md#find-in-a-thread) and
[Find in an open file](chat.md#find-in-an-open-file) for the bar controls and
history search.

## Master Control

Press `Ctrl+P` (or `Command+P` on a Mac) on any connected screen, or choose the
command icon in the sidebar's bottom icon row between Running and Panel, to open
Master Control. On a phone, open the navigation menu and tap the command icon in
its bottom icon row. Full-window screens such as Settings have no sidebar, so use
the shortcut there. Type to filter the list, then press `Enter` to run a command:

- **Find thread…** opens a thread by its ID. See
  [Open a thread by its ID](spaces-and-threads.md#open-a-thread-by-its-id).
- **Go to** opens Cases, Running, Panel, Settings, and Lab where it is available.
  From one of those screens, **Chat** takes you back to the thread or Space you left.
- **Switch to light mode** or **Switch to dark mode** changes the appearance.

The shortcut works from the composer and replaces the browser's print shortcut.
It does nothing while another dialog or menu is open.

## Sidebar navigation

Click or Tab into a sidebar, then use `Up` and `Down` to move focus through its
threads, headings, files, and other selectable rows. The focused row scrolls into
view and shows the same highlight as hovering it; `Up` and `Down` do not scroll
the sidebar on their own. `Right` opens the
details for the focused item, and `Left` closes them. On a thread, `Right` opens
its information card and `Left` or `Escape` closes it. On a section or folder
heading, `Right` expands it and `Left` collapses it.

Turn on **Use Vim navigation keys** in **Settings → Shortcuts** to use `j` and
`k` for moving through rows and `h` and `l` for closing and opening details. The
keys match the arrow keys and never act while you are typing. Text fields,
editors, menus, tabs, sliders, and resize handles keep their normal keys.
Sidebar panes are not collapsed with the arrow keys; use the leader shortcuts
`b` and `p` above.

## Sidebar selection

A normal click opens a thread and sets the selection anchor. Shift-click another
row selects the range between them. Shift+Enter extends the selection from a
focused row. With a selection, Delete or Backspace opens the confirmation dialog.
The shortcut is ignored while typing or while another dialog is open. In the
**Spaces** section, focus a Space and press `Alt+ArrowUp` or `Alt+ArrowDown` to
reorder it without switching the open Space. `Alt+1` through `Alt+5` open the
Space in that slot after any reorder.

## Related

- [Chat and approvals](chat.md)
- [The reply composer](composer.md)
- [Settings](settings.md)
