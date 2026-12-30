# Fork and forward

## Summary

Forking branches a thread without disturbing the original. Clara can fork the
whole conversation, fork from a specific message, or forward one message into a
new draft with the composer tab prefilled. A long reply can also be handled one
section at a time: **Select part** turns rendered markdown into pickable blocks,
and the selection bar can copy the slice, forward it into a new draft, or append
it to the thread's open composer. The source thread keeps running throughout.

## User flow

1. Open a thread and choose **Fork** at the bottom of the right panel. Clara
   creates a child thread with the full settled transcript, opens it, and leaves
   the source running.
2. To branch earlier, hover a user or assistant message and choose **Fork from
   here** from its action rail. The new thread contains that message and
   everything above it. On a touch screen, tap the message to open the same
   actions menu, or use its overflow button.
3. To start a new conversation from one message, choose **Forward to new thread**.
   Clara creates an empty draft in the chosen active Project in the same Space,
   switches to it, and selects its composer tab with the message text and
   attachments already filled in. One active Project is used automatically;
   with more, a selector opens with the source or active Project preselected.
4. To carry only part of a long reply, choose **Select part** on that message.
   Hovering outlines the smallest block under the pointer that a click would
   take: one list item, a paragraph, code fence, table, quote, or heading
   section. Click a heading for its whole section, click a bullet or numbered
   item for just that item, or Shift-click another block to extend the range.
5. The selection bar, centered above the messages, shows the section path and
   length. **Expand** walks up one level at a time, from a list item to its
   list, its subsection, its section, and the whole part of the reply;
   **Reduce** steps back down toward the block you picked. **Copy** puts the
   slice on the clipboard, **Forward selection** creates a new draft in the
   chosen active Project, and the add button appends the slice to this thread's
   composer after any text already there. The close button or Escape leaves the
   reply untouched.
6. Edit the forwarded text or attachments, then send it like any other prompt.
   The source thread is unchanged throughout.
7. Click the fork's title to rename it; the server titles forks
   `Parent title (fork #1)`, `(fork #2)`, and so on. Returning to the source
   from the sidebar keeps its stream, status, and unread state.

## Core business rules

1. Forking is copy-only. Clara never interrupts, archives, reverts, or edits the
   source thread, and the source's own run, unread state, and stream survive
   untouched.
2. A whole-thread fork copies the full settled transcript. A message fork uses
   the next message as the server's exclusive boundary, which copies the selected
   message and everything older; when the selected message is newest, Clara omits
   the boundary and copies the full transcript.
3. Only messages that exist in the server transcript can be fork points. Forks
   copy settled history only: an in-flight assistant reply, a running command or
   compaction, pending drafts, and local composer text do not travel into the
   child.
4. A fork inherits the parent's agent, model, metadata, and title prefix. Clara
   clears the inherited snooze marker so the branch appears in the mailbox
   immediately, and the fork starts with an empty Plan section: the copied
   to-do history stays in the transcript but only a checklist written in
   the branch is shown.
5. Forward does not write a message to the server. Clara creates an empty
   standalone thread in the chosen active Project, saves the forwarded text as
   the local composer draft, and passes attachments through navigation state.
   Active Projects are the Space's visible Projects under the Project filter
   with an online Location; several open a selector preselecting the source or
   active Project. The thread stays bound to that Project even for worktree or
   unlinked harness records, inherits agent and model only on the target
   harness, and titles from the forwarded text or first attachment name.
6. Section selection is structure-aware. A heading owns everything until the next
   heading of the same or a higher level, a block click takes the smallest
   block under the pointer (a list item with its nested items, a paragraph
   inside a quote, or a top-level paragraph, list, code fence, table, quote, or
   divider), and Shift-click unions the range with another block. Expand moves
   to the enclosing block, then section; Reduce undoes the last Expand, or
   otherwise narrows to the next smaller block around the one last picked. The
   slice is taken from the original markdown source, so formatting survives; a
   nested slice drops the indent or quote marker it sat behind. Selection is available on an expanded
   assistant text part, and its actions carry text only: reasoning, tool calls,
   and user attachments never travel with it. On a reply that is still streaming,
   the slice is the text as it stands when you trigger the action.
7. Copy, forward, and add never modify the source thread. Copy writes the slice
   to the clipboard and keeps the card open. Forward creates an empty standalone
   draft. Add reveals the current thread's composer and appends the slice after
   the existing draft text, leaving its attachments in place; it does not send.

## Edge cases

- **Source is running** — the fork copies the last settled messages and may end
  with the prompt that started the current run, without its reply.
- **Selected message is streaming** — fork and forward stay available. The fork
  copies the settled server history without the in-flight reply, a forward of
  the live reply carries the text as it stands, and the source run keeps going.
- **Selected message is newest** — a full-history fork is also the inclusive copy
  of that message; when it is the first message, the child contains just it.
- **Snoozed or archived parent** — the fork's snooze marker is cleared and the
  child is created as a normal, unarchived thread.
- **Parent with a plan** — the copy keeps the parent's to-do calls in its
  history, but the Plan section hides it until the branch writes its own
  checklist.
- **Forwarded assistant reply** — only text parts are carried over and the text
  becomes an editable user prompt; an assistant reply with no text disables
  Forward while Fork still works.
- **Heading selection** — a heading with no body forwards just the heading line,
  and skipped levels still nest, so a `###` after a `#` belongs to that `#`.
- **Nested lists** — an item carries its nested items with it; pick a nested
  item to take it alone, then Expand to reach its list, parent item, and the
  outer list in turn. Table rows are not separately pickable.
- **Reply split by tool calls** — a selection stays in the text part where it
  started; forwarding the whole message still carries every text part.
- **Selection action fails** — a toast explains the failure, and the source and
  the open composer stay as they were.

## Out of scope

- Thread export and import
- A fork tree or visual branch history
- Forking from shell, tool, synthetic, or system rows
- Forwarding to a different Space

## Known gaps

- The client exposes only the exclusive `before` boundary, so an inclusive fork
  comes from the next message's ID and relies on snapshot order.
- Forwarded text is stored as a local composer draft until sent; reloading
  keeps the text but not attachments. Forwarded assistant replies become user
  input because the harness has no stable API for injecting assistant messages.
- Antigravity forks only after a finished reply. **Fork from here** on a message of yours that has a reply is refused with that reason; fork from a reply.
- Claude Code, Pi, and Antigravity cannot truncate a conversation in place, so Fork is their route to revising an earlier message; OpenCode also offers [edit](edit.md).

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Whole-thread fork: `client.thread.fork({ threadID })`
- Message fork: `client.thread.fork({ threadID, before: nextMessageID })`
- Forward: resolve the Project and Location in
  `src/features/threads/forward.ts`, call
  `client.thread.create({ projectID, locationID, harnessID, spaceID, location })`,
  save the draft and last Project/Location, and navigate with
  `{ compose: true, draftText, draftFiles }`
- `ForwardProjectDialog` in `src/components/chat/forward-project-dialog.tsx`
  and `use-forward-message.ts` open the selector when several Projects exist
- Selection: `src/features/chat/markdown-blocks.ts` builds heading sections
  and nests contained blocks; `markdown.tsx` tags each block with source offsets;
  `src/components/chat/markdown-selection.tsx` owns hover, click, Copy, Add,
  Reduce, Expand, Escape, and the bar, portaled into a slot in `chat-page.tsx`
- Adding to the composer calls `openComposer({ text, append: true })`;
  `appendDraftText` in `src/features/chat/composer-tabs.ts` joins the slice
- Fork titles come from the server; `forwardTitleFromText` in
  `src/features/threads/forward.ts` derives forwarded titles
- Plan filtering: `thread-plan.ts` hides pre-fork to-do calls
- Mutations: `use-fork-thread.ts` and `use-forward-message.ts`; actions in
  `chat-header.tsx` and `message-actions.tsx`
- Related: [chat](index.md), [threads](../threads/index.md)

</details>
