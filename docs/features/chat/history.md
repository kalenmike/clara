# Chat history

## Summary

The chat view loads one conversation from its newest output backwards. Verbosity
changes what is drawn, never what is fetched, so hiding rows must not make older
history unreachable. A scroll-driven pass keeps fetching until a visible row
arrives, and a fallback row covers the cases where scrolling cannot start. Find
in thread searches the loaded conversation and pulls older pages into a separate
find-owned buffer without moving the reading position or advancing the live
scroll fill.

## User flow

1. Open a thread. Clara fetches the newest 100 messages and positions the list at
   the end.
2. Scroll near the top. Clara fetches the next older page and keeps the row at the
   top edge in place, so reading position does not jump.
3. Keep scrolling. If the next page is made only of hidden steps, Clara fetches
   the following page without waiting for another scroll.
4. If the loaded rows cannot fill the viewport, or a pass stops on its page limit
   or a failed request, a **Load earlier messages** row appears above the feed.
5. Press the row to start a fresh pass. It disappears once the view can scroll
   normally or no older page remains.
6. Open **Find in thread** from the magnifier in the composer header or with
   `Ctrl+F`/`Command+F`; on mobile the magnifier sits in the thread header. The bar floats just above the composer at any composer height, and is a strip at the top of the transcript on mobile. Type a query to highlight matches
   across the conversation, press Enter for the next match or Shift+Enter for the
   previous one, and press Escape or the close button to close the bar.
7. While the query is non-empty, older pages load into the find-owned buffer and
   results update incrementally. The bar reports **N found…** or **Searching
   earlier messages…** until the walk finishes; selecting an older match loads
   the pages through it and scrolls to it.
8. Star any message from its hover menu, or the overflow menu on a phone. Once a thread has a star,
   the find bar shows a star toggle that hides every other row and limits the search to starred ones.
9. Close the bar to clear highlights and cancel in-flight history requests. The
   query stays for reopening on the same thread; changing threads clears it, and
   opening a file viewer closes find, which gives the file its own Find in file.

## Core business rules

1. The first page is the newest 100 messages, requested in reverse order. Older
   pages use the server cursor and merge by message ID in `chatStore`.
2. Scrolling within 240 pixels of the top starts a pass. Each page keeps the
   first visible row anchored so prepended content does not move the reading
   position.
3. **Newest-edge following.** A thread opens at its newest output and follows
   the end as rows are appended, streaming content grows, or the viewport
   resizes. Scrolling away, loading older history, or jumping to a message, find
   result, tool call, or saved reading position stops following, and later
   content changes leave the viewport where it is. Returning to the bottom or
   choosing an action that goes to the newest output resumes following; a
   programmatic jump that lands at the bottom does not.
4. A page made only of hidden steps adds no row and leaves the viewport in place.
   The same pass therefore fetches the next page immediately instead of waiting
   for a scroll event that may never arrive.
5. A pass stops when a visible row arrives, the cursor is exhausted, or ten
   consecutive pages have loaded. The limit hands control to the fallback row.
6. The fallback row appears only when history loading cannot proceed on its own:
   the loaded rows fit the viewport, a pass reached its page limit, or a request
   failed. It never appears during healthy scroll pagination.
7. An all-hidden page still mounts the feed and offers the fallback row instead
   of looking like an empty thread. The whole history stays reachable.
8. A failed older-page request shows the usual toast and leaves the fallback row
   available for a retry.
9. **Find in thread** is local only: there is no server-side search or index, and
   the query never leaves the browser. Matching is case-insensitive, literal, and
   non-overlapping over conversation message bodies for the current verbosity:
   user and assistant Markdown text and code, reasoning and tool content and
   shell commands and output when **Activity** is on, and assistant error messages
   and hints. System and event rows, status labels, timestamps, sender, model, and
   tool-header chrome, content hidden by verbosity, and attachment and agent
   badges are excluded. Matching uses message data plus the rendered Markdown
   projection: Markdown syntax is not searched, and formatting boundaries do not
   split a match. Collapsed content is searched and expands when navigated to.
10. While a non-empty query is active, older history is fetched through the
    existing cursor API into a find-owned buffer. This does not move the viewport,
    prepend to `chatStore`, or advance the live cursor or scroll fill. Results
    update incrementally; while older pages are pending, status reads **N found…**
    when matches exist or **Searching earlier messages…** when none do, not a final
    count. Closing cancels fetches, Retry restarts the walk after a failure, and a
    stale history generation discards the walk and restarts from the current
    cursor.
11. A selected result outside the live window promotes only the pages through it
    into `chatStore`, then scrolls to it. Highlights are React-rendered marks:
    every match is soft and the current match is stronger with underline and
    outline treatment, never color alone. Clipped code blocks scroll to the match
    and virtualized rows center it. Streaming, verbosity, and history changes
    update matches without stealing the current match unless it disappears.
    Closing clears highlights and keeps the query for reopening on the same
    thread; a thread change clears it, and opening a file viewer closes find.
12. **Stars** are hub-owned per thread and shared across devices, never automatic, and empty on fork.
    Every row can be starred except the typing dots and a prompt the harness has not accepted yet.
    A question answer has its own star, apart from the reply that asked.
13. The **starred view** needs no query and ignores the detail level: rows render with Activity and
    Debug on, and the saved levels do not change. Older pages load until every star is reachable.
14. The view ends when it is turned off, find closes, the thread changes, a file opens, a prompt is
    sent, a tool call is revealed, or the last star goes. The transcript then shows the selected
    match in context, or the earlier reading position when there is none at this detail level.

## Edge cases

- **Stars without rows** — a star lost to a rollback is skipped, and an empty view says so. A hub
  without star support hides the controls.
- **Harness offline** — starring works, but other devices see it on their next fetch.
- **Hidden-only first page** — the feed mounts with no rows but keeps the
  fallback row, because older history may contain visible prompts or replies.
- **Long hidden run** — ten pages load per pass; the fallback row starts another
  ten rather than looping without a bound.
- **Content fits the viewport** — no scroll event can fire, so the fallback row
  is the only control and remains until the list overflows or history ends.
- **Thread changes mid-pass** — the pass state resets with the thread, and stale
  page results are ignored by the store generation.
- **Compaction or rollback** — cached pages are dropped and the newest page is
  reloaded; a staged rollback also hides its boundary and everything after it.
- **History search pending** — the bar shows **N found…** with partial matches or
  **Searching earlier messages…** while no match is loaded yet, and only reports
  **No matches** once the walk completes.
- **History request fails** — loaded matches stay available and the bar shows
  **N found in loaded messages** or **Couldn’t search earlier messages** with
  **Retry**; retry starts the older-page walk again.
- **History generation changes mid-search** — the in-flight page is discarded and
  the walk restarts from the live store's current cursor and generation. If the
  live scroll fill advanced the cursor meanwhile, promotion resumes from the
  current live cursor instead of discarding the buffer.
- **Selected match is unloaded or folded** — promotion brings only the pages
  through the target into the live window, the row expands, and the match is
  centered after the virtualized row and any clipped code block render.
- **Match disappears** — if streaming, verbosity, or history changes remove the
  current match, selection moves to the nearest remaining match; otherwise it
  stays put. Closing clears highlights but keeps the query for the same thread,
  the query refocuses and selects on reopening, a thread change clears it, and a
  file viewer closes find.

## Out of scope

- Filtering messages by verbosity on the server or adapter
- Server-side message search, search indexes, or searching across threads
- Highlighting system rows, message chrome, attachment or agent badges, or
  Markdown syntax

## Technical appendix

- `useThreadMessages` in `use-chat.ts` returns `loaded`, `busy`, `exhausted`, or
  `failed` from `loadOlder`; `chatStore` owns the cursor and generation.
- `message-list.tsx` runs the pass, tracks `historyRevision`, and measures
  overflow against the whole list area so the fallback row cannot toggle itself.
- `use-thread-stars.ts` toggles stars; `starred-timeline.ts` maps rows to star IDs and filters them.
- `history-fill.ts` holds the page limit, the top threshold, and the pure
  decisions the list uses.
- `thread-history.ts` holds `fetchOlderHistoryPage` (shared by scroll fill and
  find) plus message merge helpers; `thread-history-backfill.ts` holds the
  find-owned buffer, drain, and promotion plan.
- `use-thread-find.ts` owns the find session; `transcript-search.ts`,
  `markdown-find.ts`, `highlighted-text.tsx`, `find-highlight.tsx`,
  `thread-find-bar.tsx`, `thread-find-shortcut.ts`, `message-item.tsx`,
  `tool-card.tsx`, `markdown.tsx`, and `message-list.tsx` render and reveal
  matches. No request sends the query.
