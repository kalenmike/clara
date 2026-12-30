# Shortcuts

## Summary

Clara follows the OpenCode keyboard model, with a global leader chord for thread, model, agent, and
info actions and direct keys for the rest. While the leader is armed, a non-interactive hint panel
shows the keys for the current level.

## User flow

1. Press `ctrl+shift+x` (`command+shift+x` on a Mac) anywhere while Clara has focus, including
   inside the composer and other text fields. Clara waits two seconds for the next key and, unless
   the Show shortcut hints switch is off, shows the available next keys at the bottom center.
2. Press `n` to create a thread and focus its composer tab, `l` for the Space thread
   list, `s` to expand Thread info, `f` for Files, `g` for Git, or `` ` `` for the terminal.
3. Press `m` for the model picker or `a` for its mode and agent settings. Both restore the composer first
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
10. Hold `ctrl+shift+space` (`Command+Shift+Space` on a Mac), speak, and release to
    send voice input. Tap to start listening and tap again to keep the words in the
    draft. It yields to overlays, other text fields, editors, and the terminal.
11. Turn **Show shortcut hints** off in **Settings → Shortcuts** to keep the leader silent while the
    panel is hidden.

## Core business rules

1. The leader is `ctrl+shift+x` (`command+shift+x` on a Mac) and expires after 2 seconds from any
   key in the sequence. It listens in capture on the whole app, so it starts on every screen and
   inside text fields, the file editor, and the terminal without taking `ctrl+x` cut or a browser
   shortcut. A modifier pressed alone does not advance or cancel it; another chord cancels the
   leader before that chord runs.
2. Shortcuts do not fire in text fields, except the leader, Tab mode cycling, `ctrl+t`, Space slots,
   [Master Control](master-control.md) (`ctrl+p`/`Command+P`), Find (`ctrl+f`/`Command+F`), and
   the [voice shortcut](voice-input.md) (`ctrl+shift+space`/`Command+Shift+Space`). The last two
   work in the thread's composer field.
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

10. While the leader is armed, the hint panel shows every key and short label at the current level,
    with the followed keys as a breadcrumb. The sequence is a tree: a branch moves into its child
    level and swaps the panel without closing the leader. Pressing a leaf key runs its command and
    closes the panel; an unknown key, Escape, blur, another chord, or the timeout closes it too.
11. The panel is non-interactive and never takes focus or pointer events. It sits centered at the
    bottom, lifted above a docked composer, and its choice follows `clara.shortcutHints` (on by
    default, synced in Preferences) with motion reduced when the system asks. The leader still runs
    commands when hints are off. Commands have no target outside the thread screen, so only the
    app-wide theme toggle is available there.

## Edge cases

- **Leader pressed alone** — the sequence and panel disappear after two seconds.
- **Leader inside a text field** — it works there; `ctrl+x` still cuts or does nothing as usual. A
  modifier pressed alone leaves the leader armed, and pressing another chord such as `ctrl+t`
  cancels the leader and lets that chord run.
- **Leader then unknown key** — the key is consumed without typing or triggering its own action, the
  panel closes, and the leader resets.
- **Hints turned off** — the leader runs commands silently and the panel never renders.
- **Leader inside a branch** — the panel replaces the root keys with that branch's keys and adds the
  pressed key to the breadcrumb; the full sequence still expires two seconds after the last key.
- **Panel with a docked composer** — it is lifted clear of the composer's top edge; in a maximized
  composer it stays at the bottom of the screen. Dialogs, menus, sheets, and toasts paint above it.
- **No Space selected** — `n` and `l` are no-ops.
- **No model variants** — `ctrl+t` is a no-op.
- **Fewer than five Spaces** — an empty slot does nothing; numbers never wrap or fall back.
- **Reordered Spaces** — the numbers follow the new order as soon as a move is committed.
- **Running agent** — Escape does not interrupt; use the stop button beside the thread title.
- **Menu open in the composer** — Escape closes the menu first, and Tab selects the highlighted
  item instead of cycling agents.
- **Browser-reserved keys** — the browser or desktop shell may intercept `ctrl+t` or
  `Alt+1..5` before Clara sees them. The `ctrl+shift+x` leader has no browser or Tauri default.
- **Dialog or menu open** — Escape closes it; the Space slots wait until it closes. With lines selected in an open file, Escape closes Find first, then clears them.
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

## Out of scope

- User-customizable keybindings or leader key
- Clickable actions inside the hint panel
- Vim or Emacs modal editing
- Shortcuts for staging, commits, revert, or worktrees

## Known gaps

- `ctrl+t` is also the browser's "new tab" shortcut and may not reach Clara in some browsers.
- The theme shortcut toggles between light and dark, keeps the selected color theme, and does not
  cycle through "system".
- Tab stages the next Plan/Act mode inside the message box, so the textarea cannot be left with
  Tab; click elsewhere to move focus.
- Settings lists the shortcut table and Show shortcut hints switch only on devices with a fine
  primary pointer; a touch device with a hardware keyboard can use the shortcuts and hints but not
  see or change the reference card.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

| Keys                                       | Action                                                                |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `ctrl+shift+x` `n`                         | New thread                                                            |
| `ctrl+shift+x` `l`                         | Space thread list                                                     |
| `ctrl+shift+x` `m`                         | Model picker                                                          |
| `ctrl+shift+x` `a`                         | Mode and agent settings                                               |
| `ctrl+shift+x` `c`                         | Compact context                                                       |
| `ctrl+shift+x` `s`                         | Open panel and expand Thread info                                     |
| `ctrl+shift+x` `f`                         | Open panel on Files (tree)                                            |
| `ctrl+shift+x` `g`                         | Open panel on Git                                                     |
| `ctrl+shift+x` `` ` ``                     | Open Tool Calls                                                       |
| `ctrl+shift+x` `h`                         | Collapse messages                                                     |
| `ctrl+shift+x` `t`                         | Toggle light/dark mode                                                |
| `ctrl+shift+x` `y`                         | Copy last reply                                                       |
| `tab`                                      | Stage the next Plan/Act mode in the message box                       |
| `ctrl+t`                                   | Stage next model variant                                              |
| `ctrl+f` / `command+f`                     | Find in thread, or in the open file (refocuses and selects the query) |
| `ctrl+shift+space` / `command+shift+space` | Hold to talk and send; tap to dictate                                 |
| `ctrl+p` / `command+p`                     | Open or close Master Control                                          |
| `escape`                                   | Close a menu or dialog, or cancel a part selection                    |
| `shift+enter`                              | Newline in the composer; extend the selected sidebar range            |
| `delete` / `backspace`                     | Open bulk delete for selected sidebar threads                         |
| `alt+1` … `alt+5`                          | Open the Space in that sidebar slot                                   |
| `alt+arrowup` / `alt+arrowdown`            | Move the focused Space in the Spaces section                          |

`ctrl+shift+x` (`command+shift+x` on a Mac) starts the leader everywhere in Clara and leaves `ctrl+x` cut alone. In an open thread, `ctrl+f`/`command+f`
belongs to the transcript, or to the open file while the file viewer replaces it; it yields to
dialogs, the terminal, and menus, selects, popovers, sheets, and hover cards. The composer and the
file viewer's read-only editor accept it. See [chat history](chat/history.md) and the [thread panel](thread-panel.md).

- Leader and hints: `src/features/shortcuts/*` (`catalog.ts`, `leader-tree.ts`, `leader-sequence.ts`,
  `leader-commands.ts`, `leader-store.ts`, `shortcut-hints.ts`, `use-leader-key.ts`),
  `src/components/shortcuts/shortcut-leader-host.tsx`,
  `src/components/shortcuts/shortcut-hints-panel.tsx`,
  `src/components/settings/shortcut-hints-card.tsx`
- Hooks: `src/hooks/use-keybinds.ts`, `src/features/spaces/use-space-shortcuts.ts`,
  `src/features/voice/use-voice-shortcut.ts`
- Find: `src/features/find/*`, `src/features/chat/use-thread-find.ts`, `src/features/files/use-file-find.ts`,
  `src/components/find/find-bar.tsx`, `src/components/chat/thread-find-bar.tsx`, `src/components/files/code-find.ts`, `src/pages/chat-page.tsx`
- Keyboard helpers: `src/lib/keyboard.ts` (`spaceShortcutIndex`, `isTextEntryTarget`,
  `primaryShiftShortcutLabel`)
- Settings lists the table and hint switch on pointer devices (`use-is-touch-device.ts`): `/settings`
- Related: [composer](chat/composer.md), [chat](chat/index.md), [history](chat/history.md), [thread panel](thread-panel.md)

</details>
