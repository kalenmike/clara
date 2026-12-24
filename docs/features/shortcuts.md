# Shortcuts

## Summary

Clara mirrors OpenCode's keyboard model so threads stay workable without the mouse.
The leader key covers thread, model, agent, and info actions; direct keys cover the rest.

## User flow

1. Press `ctrl+x` (the leader) with focus outside a text field. Clara waits two seconds for the next key.
2. Press `n` to create a thread and focus its composer tab, `l` for the Space thread
   list, `s` to expand Thread info, `g` for Git Changes, or `` ` `` for the terminal.
3. Press `m` for the model picker or `a` for the agent picker. Both restore the composer first
   if it is minimized.
4. Press `c` to compact the context, `y` to copy the last reply, `h` to fold or open every
   message, or `t` to toggle light and dark mode without changing the selected color theme.
5. Press Tab in the message box to stage the next Plan/Act mode without leaving the field.
   Press Enter on an empty message to apply only the mode.
6. Press `ctrl+t` to stage the current model's next variant.
7. Press `Alt+1` through `Alt+5` to open a sidebar Space slot. The slots follow the saved order,
   so reordering Spaces changes the mapping.
8. Press Escape to close an open menu or dialog. In the sidebar, Shift+Enter extends a
   selection; Delete or Backspace starts the delete confirmation.
9. Press `ctrl+f` (`Command+F` on a Mac) in an open thread to open Find in thread; the composer
   accepts it, and pressing it again refocuses and selects the current query.
10. Press `ctrl+p` (`Command+P` on a Mac), or the command icon in the header, to open Master
    Control. Choose **Find thread…** and paste a thread ID to open that thread in its own Space,
    or pick a destination or the light/dark toggle. Pressing the shortcut again closes it.

## Core business rules

1. The leader is `ctrl+x` and expires after 2 seconds. It only starts when focus is outside a text field.
2. Shortcuts do not fire while typing in an input, textarea, or contenteditable element, except
   mode cycling (Tab in the message box), `ctrl+t`, the Space slots, Master Control (`ctrl+p` or
   `Command+P`), and Find in thread (`ctrl+f` or `Command+F` from the composer).
3. Tab stages the next Plan/Act mode while the message box has focus and keeps focus there
   instead of indenting. Tab outside the composer is normal focus traversal. Staged choices
   apply with the next send.
4. Escape is handled by the surface in focus: it closes an open menu or dialog, or cancels an
   active part selection, and it never interrupts a run. Use the thread header's stop button to interrupt.
5. Shortcuts act on the selected thread and Space; they do nothing when the action has no target.
6. In the sidebar, Shift+Enter extends a selection and Delete or Backspace opens the delete
   confirmation for a non-empty range. Both stay inert inside text fields, open overlays, and
   while a deletion runs; the composer keeps Shift+Enter as a newline, and Backspace never
   navigates history. Only the visible sidebar surface listens: the desktop instance is inert
   below `md` and while the drawer is open; the drawer listens only inside its own sheet.
7. `Alt+1` through `Alt+5` open the Space in that sidebar slot. Slots follow the saved
   `clara.activeSpaces` order rendered in the Spaces section, so drag or
   `Alt+ArrowUp`/`Alt+ArrowDown` reordering changes the mapping; an empty slot does nothing.
   They work from text fields but wait for an open dialog or menu.
8. `Alt+ArrowUp`/`Alt+ArrowDown` move the focused Space, persist the order in
   `clara.activeSpaces`, and never switch the open Space.
9. `ctrl+f`/`Command+F` is owned by the active thread transcript while a conversation is shown.
   It works from the composer but yields to dialogs, editors, the terminal, and open menus,
   selects, popovers, sheets, and other overlays; outside a thread or with a file viewer open it
   leaves the browser default. Shift, Alt, composition, and already prevented events do not
   trigger it. Pressing it again while find is open refocuses and selects the query; inside the
   find bar Enter goes to the next match, Shift+Enter to the previous, and Escape closes it and returns focus.
10. `ctrl+p`/`Command+P` opens Master Control on every connected screen and replaces the browser's
    print shortcut. It never stacks on an open dialog, sheet, menu, select, or popover; there the
    key does nothing.
11. Find thread accepts the Clara thread ID or a Clara thread link, not a harness's own session ID.
    The hub resolves it across every Space and harness, including archived, sub-agent, and saved
    threads. Closing Master Control or going back drops a pending lookup, so it never navigates later.
12. Pasting a thread ID or link into the Master Control search offers **Open thread** directly.

## Edge cases

- **Leader pressed alone** — the sequence expires silently after two seconds.
- **Caret in a text field** — `ctrl+x` cuts or does nothing and never starts the leader; a leader
  armed before focus moved is dropped on the next key.
- **Leader then unknown key** — nothing happens; the leader resets.
- **No Space selected** — `n` and `l` are no-ops.
- **No model variants** — `ctrl+t` is a no-op.
- **Fewer than five Spaces** — an empty slot does nothing; numbers never wrap or fall back.
- **Reordered Spaces** — the numbers follow the new order as soon as a move is committed.
- **Running agent** — Escape does not interrupt; use the stop button beside the thread title.
- **Menu open in the composer** — Escape closes the menu first, and Tab selects the highlighted
  item instead of cycling agents.
- **Browser-reserved keys** — the browser or desktop shell may intercept `ctrl+t` or
  `Alt+1..5` before Clara sees them. Clara leaves `ctrl+x` to the browser while a text field has focus.
- **Dialog or menu open** — Escape closes it; the Space slots wait until it closes.
- **Part selection active** — Escape cancels the selection and leaves the run alone, even while
  the agent is working.
- **Shift+Enter in the composer** — inserts a newline; range selection applies only to a focused
  sidebar thread row.
- **Delete or Backspace** — ignored while typing, with no selection, or during a deletion; an
  open dialog or menu consumes the key first.
- **Viewport below `md` with a desktop selection** — the desktop instance is inert; the mobile
  drawer owns its own selection.
- **Find shortcut with another surface open** — dialogs, editors, the terminal, and menus,
  popovers, or sheets keep it; outside an open thread or in a file viewer it leaves native find.
- **Find bar open** — `ctrl+f`/`Command+F` refocuses and selects the query; Enter and Shift+Enter
  wrap; Escape closes and returns focus.
- **Unknown thread ID** — Find thread shows an inline error and keeps the text for editing.
- **Thread without a Space** — it has no route, so Find thread explains that instead of opening it.

## Out of scope

- User-customizable keybindings
- A which-key overlay or shortcut editor
- Vim or Emacs modal editing
- Shortcuts for staging, commits, revert, or worktrees

## Known gaps

- `ctrl+t` is also the browser's "new tab" shortcut and may not reach Clara in some browsers.
- The theme shortcut toggles between light and dark, keeps the selected color theme, and does not
  cycle through "system".
- Tab stages the next Plan/Act mode inside the message box, so the textarea cannot be left with
  Tab; click elsewhere to move focus.
- Settings lists the shortcut table only on devices with a fine primary pointer; a touch device
  with a hardware keyboard can use the shortcuts but not see the reference card.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

| Keys                            | Action                                                                |
| ------------------------------- | --------------------------------------------------------------------- |
| `ctrl+x` `n`                    | New thread                                                            |
| `ctrl+x` `l`                    | Space thread list                                                     |
| `ctrl+x` `m`                    | Model picker                                                          |
| `ctrl+x` `a`                    | Agent picker                                                          |
| `ctrl+x` `c`                    | Compact context                                                       |
| `ctrl+x` `s`                    | Open panel and expand Thread info                                     |
| `ctrl+x` `f`                    | Open panel on Files (tree)                                            |
| `ctrl+x` `g`                    | Open panel on Git Changes                                             |
| `ctrl+x` `` ` ``                | Open Tool Calls                                                       |
| `ctrl+x` `h`                    | Collapse messages                                                     |
| `ctrl+x` `t`                    | Toggle light/dark mode                                                |
| `ctrl+x` `y`                    | Copy last reply                                                       |
| `tab`                           | Stage the next Plan/Act mode in the message box                       |
| `ctrl+t`                        | Stage next model variant                                              |
| `ctrl+f` / `command+f`          | Find in thread, or in the open file (refocuses and selects the query) |
| `ctrl+p` / `command+p`          | Open or close Master Control                                          |
| `escape`                        | Close a menu or dialog, or cancel a part selection                    |
| `shift+enter`                   | Newline in the composer; extend the selected sidebar range            |
| `delete` / `backspace`          | Open bulk delete for selected sidebar threads                         |
| `alt+1` … `alt+5`               | Open the Space in that sidebar slot                                   |
| `alt+arrowup` / `alt+arrowdown` | Move the focused Space in the Spaces section                          |

`ctrl+x` only starts the leader outside text fields; inside one it stays the browser's cut. On
touch devices Enter inserts a newline and the Send button submits. In the sidebar, Shift+Enter
extends the range from the anchor; Delete and Backspace open the confirmation only outside text
fields and open dialogs. `Alt+ArrowUp`/`Alt+ArrowDown` reorder a focused Space in
`clara.activeSpaces` without switching it. `Alt+1` through `Alt+5` read that order from the
rendered sidebar list, open the matching Space, and wait while a dialog or menu is open. In an
open thread, `ctrl+f`/`command+f` belongs to the transcript, or to the open file while the file
viewer replaces it; it yields to dialogs, the terminal, and open menu, select, popover, sheet, or
hover-card overlays. The composer and the file viewer's read-only editor accept it, and Settings
lists it as **Find in thread or open file**. See [chat history](chat/history.md) and the [thread panel](thread-panel.md).

- Hooks: `src/hooks/use-keybinds.ts`, `src/features/spaces/use-space-shortcuts.ts`
- Find: `src/features/find/*`, `src/features/chat/use-thread-find.ts`, `src/features/files/use-file-find.ts`,
  `src/components/find/find-bar.tsx`, `src/components/chat/thread-find-bar.tsx`, `src/components/files/code-find.ts`, `src/pages/chat-page.tsx`
- Master Control: `src/features/master-control/*`, `src/components/master-control/*`, mounted by
  `src/components/layout/app-header.tsx`; the lookup is `GET /v1/threads/:threadID`
- Keyboard helpers: `src/lib/keyboard.ts` (`spaceShortcutIndex`, `isTextEntryTarget`)
- Settings lists the table on pointer devices (`use-is-touch-device.ts`): `/settings`
- Related: [composer](chat/composer.md), [chat](chat/index.md), [history](chat/history.md),
  [thread panel](thread-panel.md)

</details>
