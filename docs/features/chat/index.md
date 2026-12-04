# Chat

## Summary

The chat view reads and steers a harness session as an email-style thread,
streams new output, exposes tool activity behind a Verbosity menu, and pauses for
approval when the agent needs permission. Prompt and reply text renders as
GitHub-flavored Markdown with line breaks preserved, wide tables scroll
horizontally, and the composer stays plain text. Each message is a full-width,
left-aligned row with a small avatar, sender name, and timestamp above the content.

## Read when

| Document                     | Read when…                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------- |
| [approvals.md](approvals.md) | You are working on permission prompts, thinking, questions, or the plan handoff |
| [composer.md](composer.md)   | You are working on the prompt box, its tabs, attachments, or send menu          |
| [fork.md](fork.md)           | You are working on forking a session or forwarding a message                    |
| [edit.md](edit.md)           | You are working on retracting, editing, or undoing a sent message               |

## User flow

1. Open a session from the sidebar or Settings → Spaces. The app header hosts
   the title, menus, and side-panel toggle; the status bar below it names the
   active agent and whether it is thinking, idle, waiting on you, or waiting on
   its sub-agents. Its agent name switches immediately; composer choices apply on send.
2. Clara opens the thread at its newest output, below the header, status bar, and
   request panel. New output never moves it; sending or the step arrows move it.
3. Type in the composer and press Enter. The prompt appears immediately and the
   status bar switches to the live thinking summary with a stop button after it.
   A prompt sent while the agent works stays pending until the agent receives it.
4. Assistant text streams in. Choose **Activity** or **Debug** in the composer
   header's Verbosity menu to see reasoning, tool calls, shell commands, and
   notices. The **Terminal** tab in the right panel watches commands separately.
5. Tool calls appear as cards that expand to show input, output, duration, and
   status when **Activity** is on.
6. Use the stop button to interrupt a run, or to confirm a recursive stop while
   waiting on sub-agents. Sending steers the agent; the send menu queues the prompt.
7. Click a message header to fold it; the composer header button folds or opens
   every message. The Verbosity menu beside it chooses detail levels.
8. When the run is idle, the status bar reads **Idle**, **Waiting on you**, or
   **Waiting on subagents** while a delegated child run is active. Choose **Done**
   or **Reopen**; prompts and questions pause the thread; see [approvals.md](approvals.md).
9. Choose **Undo** beside **You** on a new prompt, or **Edit and resend** on any
   user message, to stop the run and replace it; see [edit.md](edit.md).

## Core business rules

1. The event stream is authoritative while a run is active; persisted history is
   loaded on open and refetched on idle to reconcile. Unknown event types are
   ignored so a newer server cannot break the view. The frame-by-frame model is
   described in [the streaming model](../../architecture/overview.md#streaming-model).
2. History loads the newest 100 messages first; scrolling near the top fetches
   older pages with the server's cursor while keeping the first visible message
   anchored. A request panel above the thread sits in normal flow, so the newest
   message starts just below it. New output never moves the view; the down arrow
   lights when output lands below the fold, and sending a prompt scrolls to the
   newest output. The arrows step by message and skip system rows, first
   revealing a header scrolled off the top edge.
3. Each message renders as one row with an avatar, sender name, timestamp, and fold control.
   A user message with `metadata.synthetic === true` uses a Zap avatar and **Automation**
   instead of your chosen profile avatar and **You**; this attribution is not gated by orchestration.
   Assistant headers show the model name, an agent chip, and the owning harness's mark.
   System rows use a tinted category avatar (**Announcement**, **Navigation**, **Plan**,
   **Skill**, **Model**, **Agent**, **Compaction**) and preview the first line. Question
   answers and confirmation handoffs use the **You** row with a **Questions** or
   **Confirmation** chip, previewing **Answered N questions.** or **Confirmed. Start Work**.
4. The newest prompt or reply starts expanded and earlier replies start
   collapsed. An assistant step does not count as a reply until it has text or
   fails, so the prompt stays expanded while the agent thinks. A collapsed
   message shows its header and one line: the prompt's first line, the first
   assistant text, or the shell command. Collapse state lives in memory for the
   open session. The fold-all button collapses every message unless they are
   already all collapsed, and only that state expands them again.
5. The composer header's **Verbosity** menu independently switches detail levels.
   **Focus** is on by default: prompts, replies, provider errors, approvals,
   question answers, and Clara plan or confirmation rows. **Activity** adds
   reasoning, tool calls, shell commands, and skills. **Debug** adds navigation,
   model and agent switches, compaction, reminders, and untagged notices. The
   choice persists locally and syncs with **Preferences**. Pending approvals
   always stay visible; their **Agent's thinking** block follows **Activity**.
   Failed turns stay visible under **Focus**.
6. Token and cost details sit in a muted footer under the content, following the
   **Cost display** setting. While **Focus** is on and **Activity** is off, the
   next visible reply absorbs hidden steps and shows one combined footer. A live
   turn that ends on hidden work keeps only three typing dots, even when system
   rows split the steps. The status bar shows the active run's thinking, tokens,
   cost, tools, and turns, then **Idle**, **Waiting on you**, or **Waiting on
   subagents** while a child run is active. Whole-session totals stay in the [session panel](../session-panel.md).

## Edge cases

- **Provider failure** — a turn that fails at the provider shows its structured
  error, HTTP status, and a plain-language next step instead of a blank reply,
  even while **Activity** is off. The error stays attached after a reload.
- **Stream disconnect** — the header health indicator becomes **Retry**, the
  provider reconnects with backoff, and missed queries refetch.
- **Session missing** — a "Session not found" state returns to the Space view in
  Settings.
- **Empty draft** — the New message view replaces the message list; the composer
  stays open and the send menu offers **Delete empty draft**.
- **Running session opened mid-run** — the stop button appears from the active
  map and clears when the run ends.
- **Very long conversation** — older pages load near the top and the first
  visible message stays in place while pages are prepended.
- **History changed** — compaction or a rollback clears cached pages and reloads
  the newest page; a staged rollback also hides its boundary and everything
  after it.
- **No preview text** — a collapsed row falls back to its first tool name,
  attachment count, or header.
- **Streaming while collapsed** — a folded message stays folded as text streams in.
- **Narrow viewport** — the session header keeps the drawer button, title, menus,
  and right-side controls; the mark and health dot move to the drawer, and stop stays pinned.

## Out of scope

- Diff review, revert, or snapshot browsing
- Todos, worktrees, interactive PTY sessions, or MCP management
- Message search inside a session

## Known gaps

- `idle` system messages are hidden to reduce noise; double-press navigation
  gestures are pointer-only, so keyboard activation performs a single step.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route: `/s/:spaceId/s/:sessionId`; start views `/` and `/s/:spaceId`
- History: `message.list` loads the newest 100 in reverse; older pages use the
  cursor form and merge by ID into `chatStore`
- Stream: `client.event.subscribe()` through `EventProvider`
- Send: `client.session.prompt({ sessionID, text, files, delivery })`
- Store: `chat-store.ts`; timeline rows come from `timeline.ts`
- Message rows: `message-item.tsx`; list, scroll, and arrows live in
  `message-list.tsx` via `composer-header-slot.tsx`, plus `message-navigation.ts`
- Collapse: `src/hooks/use-collapsed-messages.ts`; the all-messages button is in
  `chat-header.tsx` and portals into `composer-header-slot.tsx`
- Verbosity: `src/features/chat/verbosity.ts`, `use-verbosity.ts`,
  `message-visibility.ts`, `usage-summary.ts`, and `hidden-activity-row.tsx`
- Status bar: `session-status-bar.tsx` with `agent-quick-switch.tsx`; active
  agent, live turn summary, waiting state, and the run stop control
- System events: `src/features/chat/system-events.ts`,
  `src/features/chat/questions.ts`, and `system-event-row.tsx`
- Run state: `src/features/chat/use-session-status.ts`
- Message edit: `use-retract-message.ts`, `session-revert.ts`, and [edit.md](edit.md)

</details>
