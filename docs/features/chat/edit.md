# Message edit and undo send

## Summary

A sent prompt can be taken back. **Undo** after the time on the newest prompt
stops the run and puts the prompt back in the composer for the first 30 seconds
after it was sent, and **Edit** on any user message starts the same rollback
from that point. Sending the replacement removes the old message and everything
after it. A staged rollback is visible on its own and can be undone or
discarded, including after a reload or from another device.

## User flow

1. Send a prompt. For its first 30 seconds, **Undo** appears after the time
   under that prompt.
2. Choose Undo. Clara cancels the prompt if it is still queued; otherwise it
   stops the run, waits for it to settle, and rolls the conversation back to
   that message. The text and attachments return to the composer.
3. Alternatively, hover any user message and choose **Edit and resend** (the
   pencil in the message rail; on a touch screen the same action is in the
   overflow menu, which also opens by tapping the message).
4. The composer shows an edit banner. Change the text or attachments, choose
   whether to restore files, then Send. If the message has anything after it,
   confirm the replacement first.
5. The replacement is sent as a normal prompt. The old message and everything
   after it are removed; the new prompt becomes the branch point.
6. Choose **Cancel** in the edit banner to leave edit mode without sending. If
   the rollback was already staged, Cancel restores the conversation.
7. After a retraction the banner offers **Undo** to bring the messages back, and
   **Discard messages** to keep the rollback without sending a replacement.
8. Stop a run and the toast offers **Edit last message**, which opens the prompt
   that started it for correction.

## Core business rules

1. Editing is available only on a harness that advertises `threads.retract`.
   OpenCode supports it; Claude Code, Pi, and Antigravity are append-only and keep **Fork from
   here** as the way to branch from a message.
2. Inline Undo belongs to the newest prompt and closes 30 seconds after the
   prompt was created. Sending another prompt moves it; after the window closes,
   **Edit and resend** remains available. Undo cancels a prompt that is still in
   the inbox without touching the active run. Once the prompt is in the
   transcript, Clara interrupts the run, waits for it to settle, and stages a
   rollback at that message.
3. The rollback boundary is inclusive: the selected message and every message
   after it are removed from the conversation. The server keeps those rows
   visible to the API until the rollback is committed, so Clara trims them from
   the transcript locally as well.
4. A staged rollback is part of the thread. It survives a reload and appears on
   every client, and sending any prompt commits it. The composer therefore keeps
   a rollback banner visible until the person sends, undoes, or discards it.
5. The message is a plain prompt, not one that ran a command. Editing disables commands, queued delivery,
   **Save as draft**, **Start work**, and the send menu; a form must be answered
   or skipped before a replacement can be sent.
6. Files are conversation-only by default. **Restore files** in the edit banner
   opts into restoring tracked files changed by the removed turns; it is off
   unless the person asks for it, because a restore can overwrite current work.
7. Editing does not refund usage. Tokens and cost already spent stay on the
   thread, and shell commands, commits, network calls, ignored files, and
   subagent threads are not undone.
8. Starting an edit with text or attachments already in the composer asks
   before replacing that draft. Cancelling puts the draft back in place and
   leaves the message untouched.
9. Attachments travel back into the composer. Inline files become data URLs and
   URI files keep their original URI, so a file that has since moved cannot be
   restored.

## Edge cases

- **Prompt still queued** — Undo cancels it and leaves the active run alone.
- **Undo window closes** — after 30 seconds the inline control disappears; **Edit
  and resend** on the message rail still starts the same rollback.
- **Not the newest prompt** — an older real prompt never shows inline Undo, even
  inside its first 30 seconds. Automation rows never show it, so the latest real
  prompt stays eligible.
- **Reload inside the window** — the prompt carries its creation time, so the
  inline Undo returns for the remaining part of the 30 seconds.
- **Run has already finished** — Undo or Edit stages the rollback directly.
- **Run does not stop in time** — the retraction fails with a busy message; the
  prompt stays in the composer so it can be tried again.
- **Message is the first prompt** — the replacement removes the whole
  conversation after it.
- **Message is newest and had no reply** — no confirmation is needed.
- **Edit while another message is staged** — the current edit wins; the banner
  continues to show the staged rollback until it is undone or discarded.
- **Reload after a retraction** — the thread's staged rollback restores the
  banner, and the saved composer draft keeps the text.
- **Another client sends while a rollback is staged** — that send commits the
  rollback, so the removed messages are gone.
- **Harness without retract** — Edit and Undo are hidden, and the message rail
  keeps Fork and Forward.
- **Synthetic or automation prompt** — Edit is hidden; these rows represent
  automation rather than a person's prompt.

## Out of scope

- Editing or deleting an individual assistant message
- Keeping the original branch beside the edited one
- Partial-file restores or per-file selection
- Undoing commits, shell side effects, or subagent threads
- A permanent message history or trash view

## Known gaps

- A deferred edit lives only in the composer; reloading before Send turns it
  back into a normal draft and leaves the original message untouched.
- The confirmation counts the messages Clara has loaded, and a very old
  conversation may have older pages not represented in the count.
- Restoring a URI attachment fails when the referenced file no longer exists.
- Claude Code, Pi, and Antigravity cannot truncate history in place; use Fork from here.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Adapter capability: `threads.retract`
- Adapter routes: `POST /harness/v1/threads/:threadID/retract`,
  `DELETE .../retract`, `POST .../retract/commit`
- Hub routes: `POST /v1/threads/:threadID/retract`,
  `DELETE .../retract`, `POST .../retract/commit`
- OpenCode mapping: `thread.inbox.cancel` for a queued prompt,
  `thread.interrupt` + `thread.wait` for a running one, then
  `thread.revert.stage`; sending the replacement auto-commits the rollback
- Web hooks: `src/features/chat/use-retract-message.ts`; boundary and attachment
  helpers in `src/features/chat/thread-revert.ts`
- Composer state: `ComposerProvider` keeps one edit per thread and hands the
  text back through the normal draft path
- Store: `chatStore.applyRevert` trims the boundary during `thread.revert.*`
  events; `withoutRevertedMessages` repeats the trim from the thread DTO
- Notifications: send Undo is inline in the transcript; stop-to-edit, retracted,
  and restored toasts use Sonner actions
- Related: [chat](index.md), [composer](composer.md), [fork](fork.md)

</details>
