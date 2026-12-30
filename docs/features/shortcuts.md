# Shortcuts

## Summary

Clara follows the OpenCode keyboard model, with a global leader chord for thread, model, agent, and
info actions and direct keys for the rest. While the leader is armed, a non-interactive hint panel
shows the keys for the current level.

## User flow

1. Press `ctrl+shift+x` (`command+shift+x` on a Mac) anywhere while Clara has focus, including
   inside the composer and other text fields. Clara shows the available next keys in aligned columns
   at the bottom center until you run one or press Escape. With the Show shortcut hints switch off,
   it waits two seconds for the next key instead.
2. Press `n` to create a thread and focus its composer tab, `l` to focus the thread
   list, `b` to show or hide the left sidebar, `p` to open or close the right panel,
   `s` to expand Thread info, `f` for Files, `g` for Git, or `` ` `` for the terminal.
3. Press `m` for the model picker or `a` for its mode and agent settings. Both restore the composer first
   if it is minimized.
4. Press `c` to compact the context, `y` to copy the last reply, `h` to fold or open every
   message, or `t` to toggle light and dark mode without changing the selected color theme.
5. Press Tab in the message box to stage the next Plan/Act mode without leaving the field.
   Press Enter on an empty message to apply only the mode.
6. Press `ctrl+t` to stage the current model's next variant.
7. Press `Alt+1` through `Alt+5` to open a sidebar Space slot. The slots follow the saved order,
   so reordering Spaces changes the mapping.
8. Press `ctrl+f` (`Command+F` on a Mac) in an open thread to open Find in thread; the composer
   accepts it, and pressing it again refocuses and selects the current query. Use Escape for menus,
   dialogs, or part selections, or Delete and Backspace for a selected sidebar range.
9. Hold `ctrl+shift+space` (`command+shift+space` on a Mac) to send voice input, or tap to
   dictate into the draft.
10. Click or Tab into either sidebar: Up/Down move focus between its selectable items, Right opens details, and Left closes them. Right on a thread opens its information card; Left or Escape closes it. Focused section and folder headings expand and collapse with Right/Left. With Vim navigation enabled, `j`/`k` and `h`/`l` mirror the arrows.

## Core business rules

1. The leader is `ctrl+shift+x` (`command+shift+x` on a Mac) and stays armed while the
   hint panel shows. With hints off it expires 2 seconds after any key in the sequence. It listens in capture on the whole app, so it starts on every screen and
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
   `l` focuses the open thread's sidebar row, else the first visible row, else thread search; on a
   full-window screen it returns to the thread list, and below `md` it opens the drawer.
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
9. `ctrl+f`/`Command+F` is owned by the active thread transcript while a conversation is shown. It works from the composer but yields to dialogs, editors, the terminal, and open menus, selects, popovers, sheets, and other overlays; outside a thread or with a file viewer open it leaves the browser default. Shift, Alt, composition, and already prevented events do not trigger it. Pressing it again while find is open refocuses and selects the query; inside the find bar Enter goes to the next match, Shift+Enter to the previous, and Escape closes it and returns focus.
10. Sidebar navigation is scoped to the left sidebar and right panel regions. One delegated key handler resolves the focused item; regions and items add no per-row listeners. Up/Down move focus between semantic items marked in the DOM, lazily walking only as far as the next reachable item and letting native focus reveal it while painting the row's usual hover layer through CSS; hidden, collapsed, and disabled items are skipped, action icons stay on Tab, and boundaries do not wrap or scroll the outer page. Left closes only a focused open disclosure trigger; Right opens only a focused closed one. Right on a thread row opens a persistent, non-focus-stealing card, and Left or Escape dismisses it before any disclosure action. Text entry, the editor, terminal, tabs, selects, sliders, resize separators, and explicitly marked native-key controls keep their keys. `j`/`k`/`h`/`l` mirror the arrows only when the synced `clara.vimNavigation` preference is on (off by default) and never fire in text entry. `b` and `p` toggle the desktop sidebar and right panel; hiding a focused pane sends focus to its toggle, while opening waits. The mobile drawer and panel sheet keep their behavior.
11. The hint panel is a non-interactive tree: a branch swaps it to that child level and adds the followed key to its breadcrumb; a leaf runs and closes it. Only a completed command, Escape, another chord, or turning hints off closes it; unknown keys are consumed and leave it open, and time and window blur do not affect it. With hints off, unknown keys, blur, and the timeout also reset the leader. Keys sit in a fixed column beside their descriptions, in a three-column grid (two below `sm`). It never takes focus or pointer events, sits bottom-center lifted above a docked composer (bottom of a maximized one) below dialogs and menus, respects reduced motion, and follows `clara.shortcutHints` (on by default, synced). The leader still runs commands when hints are off; outside the thread screen only the app-wide theme toggle has a handler.

## Edge cases

- **Leader pressed alone** — the panel stays until a command or Escape; with hints off, the sequence
  expires after two seconds.
- **Leader inside a text field** — it works there; `ctrl+x` still cuts. A modifier alone leaves it
  armed; another chord cancels it and runs that chord instead.
- **Leader then unknown key** — the key is consumed without typing or its own action, and the
  panel stays open for another try. With hints off, the leader resets.
- **Running agent** — Escape does not interrupt; use the stop button beside the thread title.
- **Focused sidebar details** — Vim letters are inert until enabled. Right does not stack cards; Left, Escape, focus leaving the row, or the row disappearing closes the card first. Up/Down stop at the first and last items without scrolling the thread or page. Native-key controls keep their keys. Hiding a focused pane sends focus to its toggle; opening waits.
- **Menu open in the composer** — Escape closes the menu first, and Tab selects the highlighted
  item instead of cycling agents.
- **Browser-reserved keys** — the browser or desktop shell may intercept `ctrl+t` or
  `Alt+1..5` before Clara sees them. The `ctrl+shift+x` leader has no browser or Tauri default.

## Out of scope

- User-customizable keybindings or leader key
- Full Vim or Emacs modal editing; Vim navigation only aliases the sidebar scroll and reveal/dismiss keys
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

| Keys                                                                      | Action                                                                                       |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `ctrl+shift+x` `n`                                                        | New thread                                                                                   |
| `ctrl+shift+x` `l`                                                        | Focus the thread list                                                                        |
| `ctrl+shift+x` `b`                                                        | Show or hide the desktop sidebar                                                             |
| `ctrl+shift+x` `p`                                                        | Open or close the right panel                                                                |
| `ctrl+shift+x` `m`                                                        | Model picker                                                                                 |
| `ctrl+shift+x` `a`                                                        | Mode and agent settings                                                                      |
| `ctrl+shift+x` `c`                                                        | Compact context                                                                              |
| `ctrl+shift+x` `s`                                                        | Open panel and expand Thread info                                                            |
| `ctrl+shift+x` `f`                                                        | Open panel on Files (tree)                                                                   |
| `ctrl+shift+x` `g`                                                        | Open panel on Git                                                                            |
| `ctrl+shift+x` `` ` ``                                                    | Open Tool Calls                                                                              |
| `ctrl+shift+x` `h`                                                        | Collapse messages                                                                            |
| `ctrl+shift+x` `t`                                                        | Toggle light/dark mode                                                                       |
| `ctrl+shift+x` `y`                                                        | Copy last reply                                                                              |
| `tab`                                                                     | Stage the next Plan/Act mode in the message box                                              |
| `ctrl+t`                                                                  | Stage next model variant                                                                     |
| `ctrl+f` / `command+f`                                                    | Find in thread, or in the open file (refocuses and selects the query)                        |
| `ctrl+shift+space` / `command+shift+space`                                | Hold to talk and send; tap to dictate                                                        |
| `ctrl+p` / `command+p`                                                    | Open or close Master Control                                                                 |
| `escape`                                                                  | Close a menu or dialog, or cancel a part selection                                           |
| `shift+enter`                                                             | Newline in the composer; extend the selected sidebar range                                   |
| `delete` / `backspace`                                                    | Open bulk delete for selected sidebar threads                                                |
| `alt+1` … `alt+5`                                                         | Open the Space in that sidebar slot                                                          |
| `alt+arrowup` / `alt+arrowdown`                                           | Move the focused Space in the Spaces section                                                 |
| `arrowup` / `arrowdown`, `k` / `j`; `arrowright` / `arrowleft`, `l` / `h` | Move focus through the sidebar; open or close focused details (Vim keys need the preference) |

`ctrl+shift+x` (`command+shift+x` on a Mac) starts the leader everywhere in Clara and leaves `ctrl+x` cut alone. In an open thread, `ctrl+f`/`command+f`
belongs to the transcript, or to the open file while the file viewer replaces it; it yields to
dialogs, the terminal, and menus, selects, popovers, sheets, and hover cards. The composer and the
file viewer's read-only editor accept it. See [chat history](chat/history.md) and the [thread panel](thread-panel.md).

- Leader and hints: `src/features/shortcuts/*`, `src/components/shortcuts/*`,
  `src/components/settings/shortcut-hints-card.tsx`
- Hooks: `src/hooks/use-keybinds.ts`, `src/features/spaces/use-space-shortcuts.ts`, `src/features/voice/use-voice-shortcut.ts`
- Find: `src/features/find/*`, `src/features/chat/use-thread-find.ts`, `src/features/files/use-file-find.ts`,
  `src/components/find/find-bar.tsx`, `src/components/chat/thread-find-bar.tsx`, `src/components/files/code-find.ts`, `src/pages/chat-page.tsx`
- Keyboard helpers: `src/lib/keyboard.ts` (`primaryShiftShortcutLabel`)
- Settings lists the table and hint switch on pointer devices (`use-is-touch-device.ts`): `/settings`
- Related: [composer](chat/composer.md), [chat](chat/index.md), [history](chat/history.md), [thread panel](thread-panel.md)

</details>
