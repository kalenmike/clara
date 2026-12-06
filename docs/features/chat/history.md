# Chat history

## Summary

The chat view loads one conversation from its newest output backwards. Verbosity
changes what is drawn, never what is fetched, so hiding rows must not make older
history unreachable. A scroll-driven pass keeps fetching until a visible row
arrives, and a fallback row covers the cases where scrolling cannot start.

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

## Core business rules

1. The first page is the newest 100 messages, requested in reverse order. Older
   pages use the server cursor and merge by message ID in `chatStore`.
2. Scrolling within 240 pixels of the top starts a pass. Each page keeps the
   first visible row anchored so prepended content does not move the reading
   position.
3. A page made only of hidden steps adds no row and leaves the viewport in place.
   The same pass therefore fetches the next page immediately instead of waiting
   for a scroll event that may never arrive.
4. A pass stops when a visible row arrives, the cursor is exhausted, or ten
   consecutive pages have loaded. The limit hands control to the fallback row.
5. The fallback row appears only when history loading cannot proceed on its own:
   the loaded rows fit the viewport, a pass reached its page limit, or a request
   failed. It never appears during healthy scroll pagination.
6. An all-hidden page still mounts the feed and offers the fallback row instead
   of looking like an empty thread. The whole history stays reachable.
7. A failed older-page request shows the usual toast and leaves the fallback row
   available for a retry.

## Edge cases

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

## Out of scope

- Filtering messages by verbosity on the server or adapter
- Message search inside a thread

## Technical appendix

- `useThreadMessages` in `use-chat.ts` returns `loaded`, `busy`, `exhausted`, or
  `failed` from `loadOlder`; `chatStore` owns the cursor and generation.
- `message-list.tsx` runs the pass, tracks `historyRevision`, and measures
  overflow against the whole list area so the fallback row cannot toggle itself.
- `history-fill.ts` holds the page limit, the top threshold, and the pure
  decisions the list uses.
