# Session panel

## Summary

The session panel is the right-hand column of a session: **Info**, **Files**, and
**Terminal** tabs, a **Sub-agents** dock, and a **Plan** dock pinned below them.
It answers how big the conversation is, what the Project's directory holds, what
changed, which delegated runs are active, and what the agent plans. **Files** is one dock
for a lazy file tree and the Git views. Opening a file replaces the transcript
and composer; closing it returns to the live session.

## User flow

1. Open the panel from the chat header, or `ctrl+x` then `s` (Info), `f` (Files
   tree), `g` (Files Git), or `` ` `` (Terminal). It remembers the last tab.
2. Wide screens dock and resize it by dragging the left edge; narrow screens use
   a sheet.
3. **Info** shows context, cost, tokens, counts, timing, model limits, harness,
   and host, and updates live.
4. The **Sub-agents** dock lists the open thread's child runs with the sidebar's status marks and opens one when selected.
5. The **Plan** dock shows the agent's todo list, or **Request Plan** when there
   is none. Requests steer the agent to write or refresh it and stay pending
   until answered.
6. **Files → Tree** expands directories on demand and searches the directory.
   Selecting a file opens a read-only view with **Back to conversation**; the
   dock keeps its place.
7. **Files → Git → Changes** shows branch, totals, and per-file rows for the
   selected range, with a refresh control.
8. **Git → Commits** lists this session's commits and expands author, date,
   co-authors, and body. **Git → Worktrees** marks `default` and `current`.
9. **Terminal** lists commands with folded output; **Jump to live** resumes
   following after scrolling up.

## Core business rules

1. **One shell, shared state.** Tabs share a remembered tab
   (`clara.sidePanelTab`) and width (`clara.sidePanelWidth`, 240–640px, default
   320px, capped so chat keeps 360px). Only the visible tab loads data, and the
   Plan dock stays mounted.
2. **Info is read-only.** Context is the latest assistant input plus cache
   reads/writes against the model limit, clamped to 100. Totals prefer live
   usage, then the session record; synthetic messages count as automation.
3. **Cost follows the Cost setting.** **Actual** is reported; **estimated**
   multiplies input, output, reasoning (at the output rate), and cache tokens by
   the model's price tier, marks `~`, and falls back to reported cost when the
   model or price is unknown.
4. **Plan reads todos.** It renders the newest completed `todowrite` in server
   order, else the full context, and never edits. Empty clears, malformed items
   are skipped, and a forked session ignores plans from before the fork.
5. **Plan requests are steering.** They send short synthetic inputs without
   switching agent or starting work, and reach a busy session at the next safe
   step. The button is disabled until a later `todowrite`, five messages without
   one, or the run stops. Pending state survives a reload.
6. **Files is read-only and directory-scoped.** The tree lists one directory per
   request, lazily, keeps hidden files, skips heavy build/cache directories,
   caps a directory at 500 entries, and reuses the composer's file find for
   search. Paths are directory-relative and symlinks that escape it are hidden.
   The viewer opens text only, reads at most 512 KiB with a truncation note,
   refuses binary files, and never watches or writes. Reload re-reads a file.
7. **Git is scoped to the session directory and read-only.** **Working tree**,
   **Last 3 commits** (`HEAD~3..HEAD`), and **Base branch** compare at
   `location.directory`, not the Project, sorted by churn. Git runs on the
   harness host only, per
   [Host command policy](../architecture/overview.md#host-command-policy).
8. **Commits use one fixed command.** The hub builds
   `git log --since=<start> --until=<latest> -n 10` from validated timestamps and
   forwards it to the owning harness. Worktrees are Project-wide, canonical as
   `default`.
9. **The terminal is read-only.** Commands show line, status, and duration with
   output folded closed; other tools are one line. The event stream backfills
   completed commands, strips ANSI, keeps the last 400 lines, and pauses
   following on scroll.
10. **Sub-agents are delegated child sessions.** The dock lists direct children
    run by a subagent-mode agent, newest first, excluding forks, with the sidebar
    status marks; a row opens it, and the settled status bar counts and lists them.

## Edge cases

- **No usage, unknown or free model** — context falls back to session input with
  a 0% bar and a dash, and a free model estimates `$0.00`.
- **No sub-agents, an unloaded catalog, or a settled list** — the dock shows a loading or empty state and the dialog says none are running.
- **Tiered or switched model** — totals use the latest tier and current model,
  so they are approximate while per-message footers stay exact.
- **No todo tool, or an unanswered request** — the list stays empty without
  `experimental.todo`, and a request stays pending until the session stops or
  five messages arrive.
- **Draft, no Location, or no repository** — Plan asks for the brief, Files says
  the session has no directory, and Git says the directory has no repository.
- **Large, binary, or changed file** — the viewer truncates at 512 KiB, explains
  a binary file, and offers a reload instead of watching.
- **No search matches or a deep link** — the tree keeps the query and says so;
  `?file=` survives a reload but switching sessions clears it.
- **Short history, no commits, or no base** — the Git view says so, offers
  **Show last commit**, and disables **Base branch** when `vcs.base` fails.
- **Ambiguous or disabled harness** — a directory on two harnesses asks which
  one, and disabled access shows an admin-disabled state.
- **Failed or quiet terminal command** — the folded row shows status, and a long
  log keeps the newest lines with a truncation notice.
- **Switching sessions** — the panel re-reads; numbers, commits, worktrees,
  commands, and an open file never linger.

## Out of scope

- Billing, invoices, provider dashboards, quotas, or allowance display
- Per-message cost attribution, exports, and session comparison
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
- Each history read spawns one ten-second host process; the worktree list lacks
  branch, HEAD, and dirty state and can lag until a rescan.
- The terminal only backfills loaded messages, and output may be truncated.
- Files has no watcher: re-read with the viewer's reload or the tree's refresh.
- One directory is capped at 500 entries and one file at 512 KiB.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Panel and tabs: `side-panel.tsx`; width from `use-side-panel-width.ts` over `use-panel-width.ts`
- Dock and shell regions: `session-dock.tsx`, `app-shell.tsx`
- Plan and Sub-agents: `session-plan-dock.tsx`, `subagent-dock.tsx`,
  `src/features/chat/session-plan.ts`, `src/features/sessions/session-subagents.ts`,
  `use-subagent-sessions.ts`, `client.session.list({ parentID })`
- Info: `session-info-panel.tsx`, `client.session.get/context`, `client.model.list`, `src/features/cost/*`
- Files: `files-panel.tsx`, `file-tree.tsx`, `src/features/files/use-files.ts`;
  `client.file.list/read/find` over `GET /v1/files/list` and `/v1/files/read`
  (`apps/hub/server/src/api/routes/files.ts`); `?file=` opens
  `src/components/files/file-viewer.tsx` with a lazy read-only CodeMirror
  `code-viewer.tsx`
- Git: `git-panel.tsx`, `src/features/git/use-git.ts`, `client.vcs.*`, `client.worktree.*`, `client.git.log`
- Terminal: `src/components/chat/pair-terminal.tsx`,
  `src/features/chat/terminal-log.ts`, `chat-store.ts`, `session.tool.*`
- Related: [chat](chat/index.md), [composer](chat/composer.md), [sessions](sessions/index.md), [capabilities](capabilities.md)

</details>
