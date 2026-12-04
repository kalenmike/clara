---
title: Shortcuts
description: The leader key, direct keys, and sidebar selection.
sidebar_position: 10
---

# Shortcuts

Clara follows the OpenCode keyboard model. Shortcuts do not fire while you are
typing in a text field, except where noted.

## The leader key

Press `ctrl+x` with focus outside a text field. Clara waits two seconds for the
next key.

| Key     | Action                                          |
| ------- | ----------------------------------------------- |
| `n`     | New session and focus its composer tab          |
| `l`     | Space session list                              |
| `s`     | Toggle the right panel on the tab you used last |
| `f`     | Open the Files dock on its tree                 |
| `g`     | Open the Files dock on its Git view             |
| `` ` `` | Open the pair terminal                          |
| `m`     | Model picker (restores the composer)            |
| `a`     | Agent picker (restores the composer)            |
| `c`     | Compact the context                             |
| `y`     | Copy the last reply                             |
| `h`     | Fold or open every message                      |
| `t`     | Toggle light and dark mode                      |

The leader expires silently after two seconds. An unknown key resets it.

## Direct keys

| Key                             | Action                                              |
| ------------------------------- | --------------------------------------------------- |
| `Tab` / `Shift+Tab`             | Stage the next agent in the message box             |
| `ctrl+.` / `ctrl+shift+.`       | Stage the next agent from anywhere on the chat page |
| `ctrl+t`                        | Stage the current model's next variant              |
| `Escape`                        | Close a menu or dialog, or cancel a part selection  |
| `Shift+Enter`                   | New line in the composer                            |
| `Shift+Enter` on a session row  | Extend a selection from the anchor                  |
| `Alt+ArrowUp` / `Alt+ArrowDown` | Move the focused Space grip up or down              |
| `Delete` / `Backspace`          | Delete selected sessions after confirmation         |

Agent and variant keys stage a choice for the next send. The status bar's agent
control is the immediate switch. Escape closes an open menu or dialog, then
cancels a part selection. It does not interrupt a run; use the stop button in
the session header.

`ctrl+x` keeps its native cut behavior while a text field has focus. The browser
may intercept combinations such as `ctrl+t` depending on platform and focus.

## Sidebar selection

A normal click opens a session and sets the selection anchor. Shift-click another
row selects the range between them. Shift+Enter extends the selection from a
focused row. With a selection, Delete or Backspace opens the confirmation dialog.
The shortcut is ignored while typing or while another dialog is open. In the
**Spaces** section, focus a Space's grip and press `Alt+ArrowUp` or
`Alt+ArrowDown` to reorder it without switching the open Space.

## Related

- [Chat and approvals](chat.md)
- [The reply composer](composer.md)
- [Settings](settings.md)
