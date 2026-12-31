# Chat

## Summary

The chat view reads and steers one Thread, backed by a harness session: an
email-style timeline that streams new output, exposes tool activity behind a
Verbosity menu, and pauses for approval. Prompt and reply text renders as
GitHub-flavored Markdown with preserved line breaks; tables fill the message width, wrap columns at its edge, and scroll only when content cannot shrink. Links open in a new tab in the browser and in the system browser in Clara Desktop, with the full destination in a custom tooltip on hover. Each
row sits in a centered, width-limited column above a muted sender and time line.

## Read when

| Document                           | Read when…                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------- |
| [approvals.md](approvals.md)       | You are working on permission prompts, thinking, questions, or the plan handoff |
| [always-allow.md](always-allow.md) | You are working on what an always reply remembers                               |
| [yolo.md](yolo.md)                 | You are working on approving every permission automatically                     |
| [composer.md](composer.md)         | You are working on the prompt box, its tabs, attachments, or send menu          |
| [history.md](history.md)           | You are working on page loading, hidden steps, scroll, or Find in thread        |
| [fork.md](fork.md)                 | You are working on forking a thread or forwarding a message                     |
| [edit.md](edit.md)                 | You are working on retracting, editing, or undoing a sent message               |

## User flow

1. Open a thread from the sidebar or Settings → Spaces. The app header hosts the title and side-panel toggle. The title
   sits in the transcript's centered column; a docked right panel continues its left border through the header so the title
   stays in its column while the panel's tabs and toggle share the header row above it. The toggle is a right-panel outline
   whose arrow points left to open and right to close; it highlights only on hover or focus, not while the panel is docked
   open. A subthread adds a parent link and a linked thread adds a Case icon while Cases are on. Right after the title sits
   one run control: a muted spinning circle while the thread or its sub-agents work, turning into the red stop icon on hover, focus, or press, and a muted moon while nothing runs. The moon is not an action; hovering or tapping it opens a custom tooltip that explains the idle state.
2. Clara opens the thread at its newest output; sending or the step arrows move it. New output never moves it.
3. Type in the composer and press Enter. The prompt appears immediately and the stop button appears beside the title.
   A prompt counts as sent once the harness accepts it, not when the reply starts. Until then it is dimmed and reads **Waiting for agent**, **Queued**, or **Draft**.
4. Assistant text streams in. Choose **Activity** or **Debug** in the composer
   header's Verbosity menu to see reasoning, tool calls, shell commands, and
   notices. The **Tool Calls** accordion on the right panel's Activity tab watches commands separately.
5. Tool calls appear as cards that expand to show input, output, duration, and status when **Activity** is on.
6. Use the stop button to interrupt a run, or to confirm a recursive stop while
   waiting on sub-agents; the spinning working icon turns into the stop icon on hover, and the idle moon replaces it when all work ends. Sending steers the agent; the send menu queues the prompt.
7. Click a message header to fold it; the composer header button folds or opens
   every message. The Verbosity menu beside it chooses detail levels.
8. While delegated child runs are active, a slim **Waiting on N subagents** bar sits above the saved-draft and permission cards; expand it to open a run. Archive or
   **Reopen** the thread and its sub-agent tree from the right panel's thread
   actions; prompts and questions pause the thread; see [approvals.md](approvals.md).
9. Choose **Undo** beside **You** on a new prompt, or **Edit and resend** on any
   user message, to stop the run and replace it; see [edit.md](edit.md).
10. Press `Ctrl+F`/`Command+F` or the magnifier in the composer header (the thread header on mobile); with a file open, use **Find in file** or the same shortcut; see [history.md](history.md) and [thread-panel.md](../thread-panel.md).

## Core business rules

1. The event stream is authoritative while a run is active; persisted history is
   loaded on open and refetched on idle to reconcile. Unknown event types are
   ignored so a newer server cannot break the view. The frame-by-frame model is
   described in [the streaming model](../../architecture/overview.md#streaming-model).
2. History loads the newest 100 messages first; scrolling near the top fetches
   older pages with the cursor while keeping the first visible message anchored,
   continuing past hidden-only pages. A fallback row covers a view that cannot
   scroll; see [history.md](history.md). A request panel above the thread sits in
   normal flow, so the newest message starts just below it. At the bottom, new
   output stays in view; scrolling up stops that at once, even mid-stream, until the
   reader reaches the very bottom again or sends. Other bottom jumps do not resume. The
   down arrow marks below-fold output; arrows step by message, skipping system rows
   and cut-off starts.
3. Each message sits above one muted line: sender, details, and relative time (full date on hover). The hover bar sits at a fixed offset in the row's bottom-right corner, folded or expanded, and ends with the fold caret. When the row's bottom is below the transcript, the bar sticks to the transcript's bottom-right just above the composer until the row's bottom comes into view, then travels with the row. On touch screens the bar is replaced by an actions menu: tapping the message content or its folded preview opens it, while links, controls, active text selections, and the muted line keep their own tap behavior. A full-width line separates rows of different sender types; a short centered line separates rows of the same type (person, assistant, peer agent, automation, shell, or system). **Message text size** in Settings → Appearance scales message content — prose, headings, lists, tables, code, and tool output — and folded previews; it is device-local, centered on the original sizes, and leaves sender lines, times, action rails, headers, and the composer unchanged.
   **You** means the person sent it. Other user-role input reads **Agent**, **Automation**, or **Harness** from the message `origin`
   (or `metadata.synthetic === true`), with no accent border, Edit, or Undo. A finished background task is one line with a status icon and summary, opening to its command, output file, note, and result. A prompt that ran a command shows the name as a chip followed by its arguments, folded or expanded (`metadata.command`); it has no Edit, because the composer cannot replace a message with a command.
   Assistant lines name the model, agent, and token usage; there are no avatars.
   System rows name a category beside a small tinted icon (**Announcement**, **Navigation**, **Plan**,
   **Skill**, **Model**, **Agent**, **Compaction**) and preview the first line; a **Skill** row opens to its instructions. Question
   answers and confirmation handoffs use the **You** row and, expanded, name **Questions** or
   **Confirmation**, previewing **Answered N questions.** or **Confirmed. Start Work**. When voice output is enabled and its check passed, an assistant reply with speakable text adds a play/stop button to this rail (overflow menu on narrow layouts and touch screens); one speech plays at a time, the speaking reply unfolds and its words highlight as they are spoken, and **Always speak response** reads only newly finalized replies in the visible thread; see [voice output](../voice-output.md).
4. The newest prompt or reply starts expanded and earlier replies start collapsed. An
   assistant step does not count as a reply until it has text or fails, so the prompt stays
   expanded while the agent thinks. A collapsed row shows one summary line above a
   lowercase sender and short time (`you · 2m`). One tool call reads like `grep path`,
   with a clipped session-relative path or command; several sum by verb in their expanded colors, like `Thinking, grep, shell ×3`, on a second line when the reply has text.
   Prose summaries render inline Markdown with links as plain text; a summary that leaves later prose out ends with an ellipsis even when it fits, and tool calls and errors stay literal. Collapse state is per open thread and fold-all folds or reopens every message.
5. The composer header's **Verbosity** menu independently switches **Activity**
   and **Debug**, closing after each choice. Prompts, replies, provider errors, approvals, question answers,
   background task results, and Clara plan or confirmation rows are always shown. **Activity** adds
   reasoning, tool calls, shell commands, skills, and notices the harness wrote. **Debug** adds navigation,
   model and agent switches, compaction, reminders, and untagged notices. The
   choice persists locally and syncs with **Preferences**. Pending approvals
   always stay visible; their **Agent's thinking** block follows **Activity**. Failed turns stay visible.
   An expanded tool call uses a view for its tool: highlighted code for commands, a numbered file for reads, a diff for edits and
   writes, a checklist for todos, and labeled text for searches, web calls, and delegations. Anything unrecognized shows input JSON.
6. Token and cost details sit in the muted line under the content. A positive reported cost is always shown; the **Cost display** switch estimates a zero cost. If no estimate is possible, conversation footers hide the cost instead of showing Unavailable. **In** is the whole prompt, with its cached share.
   While **Activity** is off, the next visible reply absorbs hidden steps and shows one
   combined footer. Three typing dots end the feed whenever the agent works without writing,
   from the start of a run, but not while text streams or an approval or question is open.
   Trailing hidden steps add their tokens, cost, tools, and turns below the dots until the next
   reply's footer takes them over. Whole-thread totals stay in the [thread panel](../thread-panel.md).
7. **Find in thread** stays local: the query never leaves the browser and there is no index.
   It matches conversation bodies at the current verbosity, including folded and **Activity**
   content; older pages buffer without moving the view, and an open file has its own [Find in file](../thread-panel.md). Any message can be starred, and find can narrow to [starred messages](history.md).

## Edge cases

- **Provider failure** — a failed turn shows its structured error, HTTP status, and a plain-language
  next step, even while **Activity** is off. The error stays attached after a reload.
- **Disconnect** — losing the hub turns the header control into **Retry**; a dropped harness stream reconnects without showing it. Both refetch missed queries.
- **Thread missing** — a "Thread not found" state returns to the Space view in Settings.
- **Empty draft** — the New message view replaces the message list; the composer
  stays open and the right panel's thread actions offer **Delete**.
- **Running or waiting thread** — attention never hides the run control: a live run or sub-agent keeps the spinning working icon that reveals the red stop icon on hover, focus, or press, and all work ending swaps it for the idle moon.
- **History changed** — compaction or a rollback reloads the newest page; a staged rollback hides its boundary and what follows.
- **No preview text** — a collapsed row falls back to its tool calls or attachment count.
- **Streaming while collapsed** — a folded message stays folded as text streams in.
- **Narrow viewport** — the thread header keeps the drawer button, title, Find,
  and right-side controls; the mark and health dot move to the drawer, and stop stays pinned.
- **Find changes** — closing clears highlights and keeps the query for the same
  thread; a thread change clears it, opening a file closes find, and live updates
  refresh matches without moving the current match unless it disappears.

## Out of scope

- Repository diff review, revert, or snapshot browsing
- Todos, worktrees, interactive PTY threads, or MCP management
- Server-side message search, search indexes, or searching across threads

## Known gaps

- Adapters do not send replaced content, so a write shows every line as added; only OpenCode edits have line numbers.
- `idle` system messages are hidden to reduce noise; double-press navigation
  gestures are pointer-only, so keyboard activation performs a single step.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route: `/s/:spaceId/t/:threadId`; start views `/` and `/s/:spaceId`
- History: `message.list` loads the newest 100 in reverse; older cursor pages merge by ID into `chatStore`
- Stream: `client.event.subscribe()` through `EventProvider`
- Send: `client.thread.prompt({ threadID, text, files, delivery })`
- Store: `chat-store.ts`; timeline rows come from `timeline.ts`
- Message rows: `message-item.tsx`; the hover rail and overflow actions live in `message-actions.tsx`; list, scroll, and arrows live in
  `message-list.tsx` via `composer-header-slot.tsx`, plus `message-navigation.ts`
- Collapse: `src/hooks/use-collapsed-messages.ts`; the all-messages button is in
  `chat-header.tsx` and portals into `composer-header-slot.tsx`
- Verbosity: `verbosity.ts`, `use-verbosity.ts`, `message-visibility.ts`, `usage-summary.ts`, and `hidden-activity-row.tsx`
- Tool calls: `tool-view.ts` and `tool-diff.ts` feed both `tool-views/` and find; `components/code/` loads the highlighter
- Run controls: `thread-run-control.tsx` in the header, `running-subagents-panel.tsx`
  above the request cards, and the `mode-pill.tsx` composer pill.
- Find: `use-thread-find.ts`, `transcript-search.ts`, `markdown-find.ts`, and `thread-find-bar.tsx`
- System events: `src/features/chat/system-events.ts`, `src/features/chat/questions.ts`, and `system-event-row.tsx`
- Run state: `src/features/chat/use-thread-status.ts`
- Message edit: `use-retract-message.ts`, `thread-revert.ts`, and [edit.md](edit.md)

</details>
