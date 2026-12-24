# Thread panel

## Summary

The thread panel is the right-hand column of a thread with **Info**, **Files**, and **Notes** tabs. Info holds the **Thread info**, **Usage** (when the plan reports it), **Git**, and **Tool Calls** collapsible accordions at the top; **Sub-agents** and **Plan** stay pinned below the tabs. Notes is a hub-owned plain-text scratch pad for the thread. Thread info shows the model and harness, Context, Cost, Activity, and a folded Details; Git's summary sits above nested **Changes** and **Commits** sub-accordions that appear only when they have something to list, start collapsed, and scroll past ten lines. Opening a file replaces the transcript and composer; Markdown files render as formatted Markdown, and closing returns to the live thread.

## User flow

1. Open the panel from the chat header, or `ctrl+x` then `s` (Info, Thread info), `f` (Files tree), `g` (Info, Git and Changes), or `` ` `` (Info, Tool Calls). It remembers the last tab.
2. Wide screens (1280px and up) dock and resize it by dragging the left edge, with the tabs in the app header row beside the panel toggle; narrow screens use a full-width sheet with the tabs beside its close button.
3. **Info** holds collapsible top accordions: **Thread info** (model and harness, Context, Cost, Activity, Details), **Usage** (plan limits), **Git** (summary above nested **Changes** and **Commits**), and **Tool Calls**. Every accordion remembers open or closed across thread switches and panel remounts.
4. The **Sub-agents** dock lists child runs with the sidebar's status marks and opens one when selected; it stays pinned below the tabs, above **Plan**.
5. The **Plan** dock shows the agent's todo list, or **Request Plan** when empty. Requests steer the agent and stay pending; its header collapses it while keeping the count visible, and an open dock expands to its full content height.
6. **Files** expands directories on demand and searches the directory. Selecting a file opens a read-only view with **Back to conversation** and toolbar Find, wrap, and Reload; Markdown (`.md`, `.markdown`) renders formatted Markdown instead of source. `Ctrl+F`/`Command+F` or Find opens Find in file for source text, and the dock keeps its place.
7. **Notes** opens the thread's plain-text scratch pad. Typing autosaves to the hub after a short pause, and blurring or leaving the tab flushes the pending edit; a small footer shows Saving, Saved, or a failed save with **Retry**. The note follows the thread across devices, keeps local text beside a conflict banner when another device saved first, and starts empty after a fork.
8. **Git → Changes** compares the base branch with the working tree and **Git → Commits** lists up to ten commits since base; each opens into a scrollable area up to ten lines tall and expands commits on selection. **Tool Calls** lists the thread's commands and tool calls; selecting one opens it in the transcript.

## Core business rules

1. **One shell, shared state.** Info, Files, and Notes share a remembered tab (`clara.sidePanelTab`, defaulting to Info, recording any of the three, and mapping legacy Terminal and Git values to Info) and width (`clara.sidePanelWidth`, 240–640px, default 320px, capped so chat keeps 360px). Top accordions appear only on Info; Sub-agents and Plan stay pinned below the tabs and scroll as one bounded dock stack. Accordion open state persists in `clara.sidePanelAccordions` across threads and panel remounts. Git Changes and Commits start collapsed, and only an open sub-accordion mounts its query view.
2. **Thread info is read-only.** It leads with provider, model id, and variant, then the harness label and host; version, install method, and transport are in the harness tip. Each section below shows one emphasized value. Context is latest assistant input plus cache reads/writes against the model limit, clamped to 100, with max output in its tip. Cost shows the selected display mode with total tokens and the cache hit rate (cache reads over all prompt tokens); its tip lists non-zero input, output, reasoning, and cache totals and notes an estimate. Activity groups prompts into turns and shows active time, turns, and tool calls; its tip holds average turn time and wall-clock duration. Tips open on mouse hover, tap, or from the keyboard, and close when the panel scrolls. Details starts folded, copies the Thread ID, Directory, Harness ID, and optional Parent ID without printing them (the tooltip shows the value), and lists relative created and updated times with exact timestamps on hover. A closed Thread info header shows cost and context percentage.
3. **Cost follows the Cost setting.** **Actual** is reported; **estimated** multiplies input, output, reasoning (at the output rate), and cache tokens by the model's price tier, marks `~`, and falls back to reported cost when the model or price is unknown.
4. **Plan reads todos.** It renders the newest completed `todowrite` in server order, else the full context, and never edits. Empty clears, malformed items are skipped, and a forked thread ignores plans from before the fork.
5. **Plan requests are steering.** They send short synthetic inputs without switching mode or starting work, and reach a busy thread at the next safe step. The button is disabled until a later `todowrite`, five messages without one, or the run stops. Pending state survives a reload and a collapsed dock.
6. **Git is a top Info accordion.** Its summary sits above nested **Changes** and **Commits** sub-accordions, collapsed by default; `g` expands Git and Changes. Commits renders only when the summary reports commits ahead of the base. Changes renders when the working tree is dirty, its state is unknown, or commits are ahead. Neither renders while the summary loads, after it fails, or without a repository. Each shows its count and grows to ten lines before it scrolls. The Changes count is the summary's uncommitted files until commits are ahead, when it waits for the opened list. The summary leads with the branch or detached commit and the sidebar card's state label (`In main`, `Clean`, or uncommitted files and commits), then `← base`, `↓N behind` when behind > 0, the linked worktree, and the remote as `owner/repo`; its tip holds the full names and fetch/push URLs from `GET /v1/vcs/summary`. Without a repository it says `No version control exists.`; failed reads offer Retry. A closed Git header shows the state label. Refresh sits in the open header and invalidates the summary and both Git views.
7. **Files is read-only and directory-scoped.** The tree lists one directory per request, lazily, keeps hidden files, skips heavy build/cache directories, caps a directory at 500 entries, hides escaping symlinks, and reuses the composer's file find for search. The viewer opens text only, reads at most 512 KiB with a truncation note, refuses binary files, never watches or writes, and reloads on demand. Markdown files render through the shared Markdown renderer as formatted content; other text files use the source viewer. Find in file searches loaded source text with the same case-insensitive literal matching, highlights, count, wrap-around navigation, and close behavior as Find in thread, plus a toolbar button; it keeps the query for the same file, resets on another file, recomputes on reload, and covers only shown text when truncated.
8. **Git is scoped to the thread's working tree (not the Project) and read-only.** It reads the thread's `worktree` when the adapter reports one (Claude Code and Pi) and the thread directory otherwise; OpenCode moves the thread directory itself. Files stays on the thread directory. Changes has no selector and diffs the working tree against the base commit (the base branch's merge-base commit hash), or HEAD without a base, with a total bar and churn-sorted one-line file rows on the harness host.
9. **Commits use one fixed command.** Commits lists up to ten commits in `base..HEAD` using the base commit, not thread timing. The hub validates a base commit hash, builds `git log <base>..HEAD -n 10 --format=...`, and forwards it to the owning harness. Without a base, the Commits sub-accordion is hidden.
10. **Tool Calls is read-only.** It lives in a top Info accordion rather than a tab and lists only commands and tool calls, never prompts: a one-line truncated command or tool name with its main argument, the description, then the transcript's status icon and duration (a timeout or kill is also named). Commands are syntax colored and other tool names use their transcript tone. A backgrounded call keeps the running icon, labelled `background`, until the harness reports its work ended, matched by the originating tool call from the running-tools endpoint; harnesses that do not report background work show it as done. The header shows idle, running, retrying, or reconnecting on the right; background work counts as running even when the thread is idle. Selecting a row turns on Activity verbosity when it is off, closes an open file, unfolds the message and its tool card, and scrolls the card into view; below 1280px it also closes the panel. The list keeps the last 300 calls and follows the newest until scrolled up. The header shows a hairline and a faint shadow over the list while calls are scrolled beneath it, and a line marks the end of the scroll area.
11. **Sub-agents are delegated child threads.** The dock lists every direct non-fork child newest first with status marks; a row opens it, and the open child's header returns to its parent.
12. **Usage shows the plan the thread draws on.** It sits below Thread info and lists each plan limit on one line with its relative reset time and used percentage, above a bar that turns amber above 70% and red above 85% or when the limit is reached; the exact reset time is in its tip, and a reached limit says so. The header names the plan and, when closed, adds the highest percentage. Context uses the same bar. Claude Code reports 5-hour, weekly, and per-model weekly limits; OpenCode reports the OpenCode Go rolling, weekly, and monthly limits. It refreshes when a run finishes. The accordion is absent, with no loading or error state, when the adapter lacks the `usage` capability, the read fails or returns no plan, or the thread's model belongs to another provider.
13. **Notes are hub-owned plain text.** One note belongs to each public thread ID, stores in the hub database without calling a harness, and survives harness disconnects, archived threads, and saved-thread views. Saves are debounced, flushed on blur, tab change, thread switch, visibility loss, and unmount, and sent with the revision they started from; a mismatch returns the current note and shows **Reload latest** or **Keep mine**. Loading, save failures, and retries never discard local text, and clearing the editor saves an empty note. Forked threads start with an empty note; deleting a thread removes its note.

## Edge cases

- **No usage, canonical or unknown model** — canonical IDs resolve to their alias row for name, limits, and prices; without usage context falls back to input; an unknown limit shows dashes and no bar.
- **No plan usage** — API-key, Bedrock, Vertex, Ollama, and custom-endpoint Claude accounts, OpenCode locations not signed in to an OpenCode Console workspace with Go, OpenCode servers without the usage route, and Pi show no Usage accordion. A failed refresh keeps the last values.
- **No sub-agents or a settled list** — the dock shows a loading or empty state and the dialog says none are running.
- **Tiered or switched model** — totals use the latest tier and current model, so they are approximate while per-message footers stay exact.
- **No todo tool, or an unanswered request** — the list stays empty without `experimental.todo`, and a request stays pending until the thread stops or five messages arrive.
- **Draft, no Location, or no repository** — Plan asks for the thread, Files says no directory, and Git's summary says `No version control exists.` with Retry on failure.
- **Large, binary, Markdown, or changed file** — the viewer truncates at 512 KiB, explains a binary file, renders Markdown as formatted content without source Find or wrap controls, and offers reload instead of watching; Find covers only shown source text and needs loaded text.
- **Missing, cleared, or failed note** — a thread with no saved note opens blank; a save failure keeps the typed text with **Retry**; a conflict keeps local edits until the user reloads or keeps them; a deleted thread drops its note.
- **No search matches or a deep link** — the tree keeps the query and says so; `?file=` survives a reload but switching threads clears it.
- **Short history, no commits, or no base** — the summary omits `← base` and `↓N behind`; Changes falls back to HEAD without a base and is hidden when there is nothing to compare, and Commits is hidden.
- **Ambiguous or disabled harness** — a directory on two harnesses asks which one, and disabled access shows an admin-disabled state.
- **Failed or quiet terminal command** — the folded row shows status, and a long log keeps the newest lines with a truncation notice.
- **Switching threads** — the panel re-reads; numbers, commits, commands, an open file, and its find query never linger while accordion open states persist.

## Out of scope

- Billing, invoices, provider dashboards, extra-usage credits, and OpenCode Console budgets
- Per-message cost attribution, exports, and thread comparison
- Editing or trimming context, or editing todos from Clara
- Staging, committing, discarding, pushing, resetting, patches, blame, per-file history, pagination, and diff-level commit views
- Editing, saving, creating, deleting, renaming, or watching files; binary and image previews, multi-file tabs, and a diff viewer
- Rich-text or Markdown notes, checklists, note search, exports, copying notes on fork, or live collaborative editing
- Language servers, diagnostics, autocomplete, and any Git write
- Interactive shells, PTYs, stdin, terminal emulation, running commands, and persisting terminal output

## Known gaps

- Context and estimated cost are approximations from message and cache tokens; a switched model makes the total approximate.
- Plan usage depends on experimental Claude Code and OpenCode interfaces, so a harness update can hide it. Claude Code values may lag by up to a minute.
- The harness has no todo endpoint, so Plan depends on `todowrite` being in the transcript.
- Commit history covers `base..HEAD`: commits reachable only from the base branch are excluded, and only the newest ten show. Each history read spawns one ten-second host process.
- The terminal only backfills loaded messages, and output may be truncated.
- Files has no watcher: reload from the viewer or refresh the tree. One directory is capped at 500 entries and one file at 512 KiB; Find in file covers only loaded source text and has no regex, whole-word, selection prefill, or replace. Markdown files render formatted content without Find in file.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Panel, tabs, accordions, and persistence: `side-panel.tsx`, `thread-dock.tsx`, `app-shell.tsx`, `tool-calls-dock.tsx`, `use-persistent-accordion.ts`, `use-side-panel-width.ts`, `src/lib/storage.ts` (`clara.sidePanelTab`, `clara.sidePanelAccordions`)
- Notes: `notes-panel.tsx`, `src/features/notes/*`, `client.thread.notes.get/update`, `GET/PUT /v1/threads/:threadID/notes`, hub `thread_notes`
- Plan and Sub-agents: `thread-plan-dock.tsx`, `subagent-dock.tsx`, `src/features/chat/thread-plan.ts`, `src/features/threads/thread-subagents.ts`, `use-subagent-threads.ts`
- Thread info: `thread-info-dock.tsx`, `thread-info-panel.tsx`, `thread-activity-section.tsx`, `thread-details-section.tsx`, `thread-info-parts.tsx`, `src/features/chat/use-context-usage.ts`, `src/features/chat/thread-activity.ts`, `client.thread.get/context`, `client.model.list`, `src/features/cost/*`
- Usage: `plan-usage-dock.tsx`, `src/features/usage/*`, `client.usage.get`
- Files: `files-panel.tsx`, `file-tree.tsx`, `src/features/files/use-files.ts`, `src/features/files/use-file-find.ts`, `client.file.list/read/find`; `?file=` opens `src/components/files/file-viewer.tsx`, rendering `.md`/`.markdown` through `src/components/chat/markdown.tsx` and other text through lazy CodeMirror `code-viewer.tsx` and `code-find.ts`; shared controls and matching live in `components/find/find-bar.tsx` and `src/features/find/*`
- Git: `thread-git-section.tsx`, `git-panel.tsx`, `thread-vcs-section.tsx`, `branch-state-label.tsx`, `src/features/git/use-git.ts`, `client.vcs.*`, `client.git.log`
- Tool Calls: `src/components/layout/tool-calls-dock.tsx`, `src/components/chat/tool-call-list.tsx`, `src/features/chat/tool-calls.ts`, `chat-store.ts`, `thread.tool.*`
- Related: [chat](chat/index.md), [composer](chat/composer.md), [threads](threads/index.md), [capabilities](capabilities.md)

</details>
