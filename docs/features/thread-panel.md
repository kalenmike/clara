# Thread panel

## Summary

The thread panel is the right-hand column of a thread: **Info**, **Files**, and
**Terminal** tabs, a **Sub-agents** dock, and a **Plan** dock pinned below them.
It answers how big the conversation is, what the Project's directory holds, what
changed, which delegated runs are active, and what the agent plans. **Files** is
the lazy file tree, while **Info** ends with a collapsible **Git** dock carrying
Info, Changes, and Commits tabs. Opening a file replaces the transcript and
composer; closing it returns to the live thread.

## User flow

1. Open the panel from the chat header, or `ctrl+x` then `s` (Info), `f` (Files
   tree), `g` (Info → Git Changes), or `` ` `` (Terminal). It remembers the last tab.
2. Wide screens dock and resize it by dragging the left edge; narrow screens use
   a sheet.
3. **Info** shows Thread info (ID, directory, and parent when present), Context,
   Harness with its model line, Cost, Activity, and the expanded Git dock: **Info**
   names the provider, branch or worktree, base, dirty state, and commits ahead;
   **Changes** shows branch, totals, and per-file rows with refresh; **Commits**
   lists this thread's commits.
4. The **Sub-agents** dock lists the open thread's child runs with the sidebar's status marks and opens one when selected.
5. The **Plan** dock shows the agent's todo list, or **Request Plan** when there
   is none. Requests steer the agent to write or refresh it and stay pending.
   Its header collapses and expands it while keeping the count visible.
6. **Files** expands directories on demand and searches the directory.
   Selecting a file opens a read-only view with **Back to conversation**; the
   dock keeps its place.
7. **Git → Commits** expands author, date, co-authors, and body for a commit.
8. **Terminal** lists commands with folded output; **Jump to live** resumes
   following after scrolling up.

## Core business rules

1. **One shell, shared state.** Tabs share a remembered tab
   (`clara.sidePanelTab`) and width (`clara.sidePanelWidth`, 240–640px, default
   320px, capped so chat keeps 360px). Only the visible tab loads data; the Git
   dock loads only its expanded, active view, and the Plan dock stays mounted.
2. **Info is read-only.** Context is latest assistant input plus cache reads/writes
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
6. **Git is a collapsible dock at the bottom of Info.** It starts expanded with
   Info, Changes, and Commits tabs; the shortcut opens Changes. Info is a provider
   summary headed by the provider (`Git`, or `No version control exists.`), with a
   status icon, branch or detached short commit, base, worktree, commits ahead or
   no commits, and dimmed primary remote URLs from `GET /v1/vcs/summary`. A failed
   read, including a missing worktree, offers Retry.
7. **Files is read-only and directory-scoped.** The tree lists one directory per
   request, lazily, keeps hidden files, skips heavy build/cache directories,
   caps a directory at 500 entries, and reuses the composer's file find for
   search. Paths are directory-relative and symlinks that escape it are hidden.
   The viewer opens text only, reads at most 512 KiB with a truncation note,
   refuses binary files, and never watches or writes. Reload re-reads a file.
8. **Git is scoped to the thread directory and read-only.** **Working tree**,
   **Last 3 commits** (`HEAD~3..HEAD`), and **Base branch** compare at
   `location.directory`, not the Project, sorted by churn, on the harness host.
9. **Commits use one fixed command.** The hub builds
   `git log --since=<start> --until=<latest> -n 10` from validated timestamps and
   forwards it to the owning harness.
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
  directory, and Git says no repository. Git Info says `No version control exists.`
  and keeps Retry when a read fails.
- **Large, binary, or changed file** — the viewer truncates at 512 KiB, explains
  a binary file, and offers a reload instead of watching.
- **No search matches or a deep link** — the tree keeps the query and says so;
  `?file=` survives a reload but switching threads clears it.
- **Short history, no commits, or no base** — the Git view says so, offers
  **Show last commit**, and disables **Base branch** when `vcs.base` fails.
- **Ambiguous or disabled harness** — a directory on two harnesses asks which
  one, and disabled access shows an admin-disabled state.
- **Failed or quiet terminal command** — the folded row shows status, and a long
  log keeps the newest lines with a truncation notice.
- **Switching threads** — the panel re-reads; numbers, commits, commands, and
  an open file never linger.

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
- Commit scope is time-based: a manual commit in the window is included, an
  amended commit keeps its author date, and only the newest ten show.
- Each history read spawns one ten-second host process.
- The terminal only backfills loaded messages, and output may be truncated.
- Files has no watcher: re-read with the viewer's reload or the tree's refresh.
- One directory is capped at 500 entries and one file at 512 KiB.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Panel, tabs, and docks: `side-panel.tsx`, `thread-dock.tsx`, `app-shell.tsx`, `use-side-panel-width.ts`
- Plan and Sub-agents: `thread-plan-dock.tsx`, `subagent-dock.tsx`, `src/features/chat/thread-plan.ts`, `src/features/threads/thread-subagents.ts`, `use-subagent-threads.ts`
- Info: `thread-info-panel.tsx`, `thread-activity-section.tsx`, `thread-git-section.tsx`, `thread-vcs-section.tsx`,
  `src/features/chat/thread-activity.ts`, `src/features/git/use-git.ts`, `client.thread.get/context`, `client.model.list`, `src/features/cost/*`
- Files: `files-panel.tsx`, `file-tree.tsx`, `src/features/files/use-files.ts`, `client.file.list/read/find`;
  `?file=` opens `src/components/files/file-viewer.tsx` with a lazy CodeMirror `code-viewer.tsx`
- Git: `thread-git-section.tsx`, `git-panel.tsx`, `src/features/git/use-git.ts`, `client.vcs.*`, `client.git.log`
- Terminal: `src/components/chat/pair-terminal.tsx`, `src/features/chat/terminal-log.ts`, `chat-store.ts`, `thread.tool.*`
- Related: [chat](chat/index.md), [composer](chat/composer.md), [threads](threads/index.md), [capabilities](capabilities.md)

</details>
