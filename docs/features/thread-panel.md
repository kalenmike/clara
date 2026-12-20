# Thread panel

## Summary

The thread panel is the right-hand column of a thread: **Files** and **Terminal**
tabs, then **Thread info**, **Git**, **Sub-agents**, and **Plan** docks pinned
below them. Thread info carries the thread details, Context, Harness, Cost, and
Activity; Git's summary sits above its **Changes** and **Commits** tabs. Opening
a file replaces the transcript and composer; closing returns to the live thread.

## User flow

1. Open the panel from the chat header, or `ctrl+x` then `s` (Thread info), `f`
   (Files tree), `g` (Git Changes), or `` ` `` (Terminal). It remembers the last tab.
2. Wide screens dock and resize it by dragging the left edge; narrow screens use
   a sheet.
3. The pinned docks stack in order: **Thread info** (ID, directory, parent,
   Context, Harness, Cost, Activity) then **Git**, whose summary sits above
   **Changes** and **Commits**: status icon, branch or detached commit `←` base,
   `· ↓N behind`, worktree and `· no commits` or `· +N commits`, and remote URLs.
4. The **Sub-agents** dock lists the open thread's child runs with the sidebar's status marks and opens one when selected.
5. The **Plan** dock shows the agent's todo list, or **Request Plan** when there
   is none. Requests steer the agent to write or refresh it and stay pending.
   Its header collapses it while keeping the count visible, and an open dock expands to its full content height.
6. **Files** expands directories on demand and searches the directory. Selecting a file
   opens a read-only view with **Back to conversation** and toolbar Find, wrap, and Reload;
   `Ctrl+F`/`Command+F` or Find opens Find in file, and the dock keeps its place.
7. **Git → Commits** lists up to ten commits since base and expands each commit.
8. **Terminal** lists commands with folded output; **Jump to live** resumes
   following after scrolling up.

## Core business rules

1. **One shell, shared state.** Files and Terminal share a remembered tab
   (`clara.sidePanelTab`, defaulting to Files and mapping legacy Info and Git
   values to Files) and width (`clara.sidePanelWidth`, 240–640px, default 320px,
   capped so chat keeps 360px). Only the visible tab loads data; Thread info,
   Git, Sub-agents, and Plan stay pinned below in that order, collapse from their
   headers, and scroll as one bounded dock stack. Thread info, Git, and an open
   Plan dock expand fully without an inner scrollbar; Git loads only its active
   view and Plan stays mounted.
2. **Thread info is read-only.** Context is latest assistant input plus cache reads/writes
   against the model limit, clamped to 100, with max output. Provider, model id,
   and variant sit at the bottom of Harness. Activity groups user prompts into turns,
   counts tool calls and tool results, sums turn durations for active time and
   average, measures first-turn-start to last-turn-end wall clock, and shows
   relative created and updated times with exact timestamps on hover.
3. **Cost follows the Cost setting.** **Actual** is reported; **estimated**
   multiplies input, output, reasoning (at the output rate), and cache tokens by
   the model's price tier, marks `~`, and falls back to reported cost when the
   model or price is unknown.
4. **Plan reads todos.** It renders the newest completed `todowrite` in server
   order, else the full context, and never edits. Empty clears, malformed items
   are skipped, and a forked thread ignores plans from before the fork.
5. **Plan requests are steering.** They send short synthetic inputs without
   switching mode or starting work, and reach a busy thread at the next safe
   step. The button is disabled until a later `todowrite`, five messages without
   one, or the run stops. Pending state survives a reload and a collapsed dock.
6. **Git is a collapsible dock pinned below Thread info.** Its summary sits above
   **Changes** and **Commits**; `g` opens Changes, the default. It shows a clean/dirty icon,
   branch or detached commit `←` base, `· ↓N behind` when behind > 0, the linked worktree
   with `· no commits` or `· +N commits`, remote fetch/push URLs from `GET /v1/vcs/summary`, or `No version control exists.`; failed reads offer Retry.
7. **Files is read-only and directory-scoped.** The tree lists one directory per request, lazily, keeps hidden files,
   skips heavy build/cache directories, caps a directory at 500 entries, hides escaping symlinks, and reuses the
   composer's file find for search. The viewer opens text only, reads at most 512 KiB with a truncation note, refuses
   binary files, never watches or writes, and reloads on demand. Find in file searches loaded text with the same
   case-insensitive literal matching, highlights, count, wrap-around navigation, and close behavior as Find in thread,
   plus a toolbar button; it keeps the query for the same file, resets on another file, recomputes on reload, and covers only shown text when truncated.
8. **Git is scoped to the thread directory (not the Project) and read-only.**
   Changes has no selector and always shows **base branch → working tree**:
   branch changes since base plus staged, unstaged, and untracked changes, with a fixed
   `<branch|worktree|detached> ← <base>` header (working tree vs HEAD without a base), churn-sorted per-file rows, and a total bar on the harness host.
9. **Commits use one fixed command.** Commits lists up to ten commits in
   `base..HEAD` (the branch's commits since base, not thread timing). The hub
   validates a base commit hash, builds `git log <base>..HEAD -n 10 --format=...`,
   and forwards it to the owning harness. Without a base, Commits is unavailable.
10. **The terminal is read-only.** Commands show line, status, and duration with
    output folded closed; other tools are one line. The event stream backfills
    completed commands, strips ANSI, keeps the last 400 lines, and pauses
    following on scroll.
11. **Sub-agents are delegated child threads.** The dock lists every direct
    non-fork child newest first with status marks; a row opens it, and the open child's header returns to its parent.

## Edge cases

- **No usage, canonical or unknown model** — canonical IDs resolve to their alias
  row for name, limits, and prices; without usage context falls back to input with 0% and a dash.
- **No sub-agents or a settled list** — the dock shows a loading or empty state and the dialog says none are running.
- **Tiered or switched model** — totals use the latest tier and current model,
  so they are approximate while per-message footers stay exact.
- **No todo tool, or an unanswered request** — the list stays empty without
  `experimental.todo`, and a request stays pending until the thread stops or
  five messages arrive.
- **Draft, no Location, or no repository** — Plan asks for the thread, Files says no
  directory, and Git's summary says `No version control exists.` with Retry on failure.
- **Large, binary, or changed file** — the viewer truncates at 512 KiB, explains a binary file,
  and offers a reload instead of watching; Find covers only the shown text and needs loaded text.
- **No search matches or a deep link** — the tree keeps the query and says so;
  `?file=` survives a reload but switching threads clears it.
- **Short history, no commits, or no base** — the summary omits `← base` and
  `↓N behind`; Changes shows `No changes.` or falls back to HEAD, and Commits is empty or unavailable.
- **Ambiguous or disabled harness** — a directory on two harnesses asks which
  one, and disabled access shows an admin-disabled state.
- **Failed or quiet terminal command** — the folded row shows status, and a long
  log keeps the newest lines with a truncation notice.
- **Switching threads** — the panel re-reads; numbers, commits, commands, an open file, and its find query never linger.

## Out of scope

- Billing, invoices, provider dashboards, quotas, or allowance display
- Per-message cost attribution, exports, and thread comparison
- Editing or trimming context, or editing todos from Clara
- Staging, committing, discarding, pushing, resetting, patches, blame, per-file
  history, pagination, and diff-level commit views
- Editing, saving, creating, deleting, renaming, or watching files; binary and
  image previews, multi-file tabs, and a diff viewer
- Language servers, diagnostics, autocomplete, and any Git write
- Interactive shells, PTYs, stdin, terminal emulation, running commands, and
  persisting terminal output

## Known gaps

- Context and estimated cost are approximations from message and cache tokens;
  a switched model makes the total approximate.
- The harness has no todo endpoint, so Plan depends on `todowrite` being in the
  transcript.
- Commit history covers `base..HEAD`: commits reachable only from the base
  branch are excluded, and only the newest ten show.
- Each history read spawns one ten-second host process.
- The terminal only backfills loaded messages, and output may be truncated.
- Files has no watcher: reload from the viewer or refresh the tree. One directory is capped at 500 entries and one
  file at 512 KiB; Find in file covers only loaded text and has no regex, whole-word, selection prefill, or replace.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Panel, tabs, and docks: `side-panel.tsx`, `thread-dock.tsx`, `app-shell.tsx`, `use-side-panel-width.ts`
- Plan and Sub-agents: `thread-plan-dock.tsx`, `subagent-dock.tsx`, `src/features/chat/thread-plan.ts`, `src/features/threads/thread-subagents.ts`, `use-subagent-threads.ts`
- Thread info: `thread-info-dock.tsx`, `thread-info-panel.tsx`, `thread-activity-section.tsx`,
  `src/features/chat/thread-activity.ts`, `client.thread.get/context`, `client.model.list`, `src/features/cost/*`
- Files: `files-panel.tsx`, `file-tree.tsx`, `src/features/files/use-files.ts`, `src/features/files/use-file-find.ts`,
  `client.file.list/read/find`; `?file=` opens `src/components/files/file-viewer.tsx` with lazy CodeMirror `code-viewer.tsx`
  and `code-find.ts`; shared controls and matching live in `components/find/find-bar.tsx` and `src/features/find/*`
- Git: `thread-git-section.tsx`, `git-panel.tsx`, `thread-vcs-section.tsx`, `src/features/git/use-git.ts`, `client.vcs.*`, `client.git.log`
- Terminal: `src/components/chat/pair-terminal.tsx`, `src/features/chat/terminal-log.ts`, `chat-store.ts`, `thread.tool.*`
- Related: [chat](chat/index.md), [composer](chat/composer.md), [threads](threads/index.md), [capabilities](capabilities.md)

</details>
