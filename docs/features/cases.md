---
title: Case management
description: User-created collections of threads and notes for tracking work across conversations.
---

# Case management

## Summary

A **Case** groups threads that belong to the same piece of work and holds a log
of deliberate notes about it. The hub owns Cases, their thread links, and their
logs. Cases are always available; they have no settings, background work, or
automatic lifecycle. A Case starts when someone creates it and ends when it is
deleted. Archiving puts it away without touching its threads; the only two
lifecycle states are open and archived.

## User flow

1. Open **Cases** from the sidebar for the active Space, or use **Add to case**
   in the thread's **Cases** sidebar tab.
2. Create a Case with a name and optional description. A Case can start with no
   threads.
3. Link threads explicitly. A thread can belong to several Cases, across
   Projects in the same Space. Linking a thread automatically includes all of
   its subthreads.
4. Add log entries with a category and a note. Both humans and agents can author
   entries; each entry records who wrote it and when it was last changed.
5. Archive, restore, or delete a Case from the Case page's top-right ellipsis
   menu. The Cases list defaults to open Cases and has an Archived view; a
   thread's **Cases** accordion in the sidebar tab lists its Cases; its header plus opens Add to case.

## Core business rules

1. **Nothing creates or updates a Case automatically.** Creating a Case, linking
   or removing a thread, and writing a log are explicit actions. Thread activity
   does not create Cases, summaries, plans, or status changes.
2. **Cases own their record, links, and logs only.** Archiving or deleting a
   Case never archives or deletes threads. Deleting a thread removes its links
   but keeps Cases and logs. Removing a link never removes a thread.
3. **Thread membership follows explicit links and the thread tree.** Only direct
   links are stored. A linked thread includes every current descendant; later
   subthreads join shortly after the harness reports them. A thread linked directly
   and through an ancestor stays included if the direct link is removed.
4. **Cases are Space-scoped and Project-free.** Threads can come from different
   Projects in the Case's Space, but not from another Space.
5. **Archived means read-only.** An archived Case accepts no edits, links, logs,
   or edits to existing logs until restored. Archiving, restoring, and deleting
   remain available.
6. **Logs are authored content.** Each entry has a required free-text category,
   a note, an immutable author, and created and updated timestamps. Categories
   are suggestions, not a configured taxonomy. Link and lifecycle actions do not
   create log entries.
7. **Attribution is durable.** Authors are captured as a human or agent identity
   with a display name. Agent entries also record the source thread. Future
   human users fit the same model without changing stored entries.

## Threads in a Case

The thread picker searches the Case's Space across Projects and harnesses and
shows which subthreads will be included. A thread can be linked directly even
when an ancestor includes it; the direct link is kept independently. The Case
page shows explicit links as roots with their included descendants underneath.
An inherited thread shows its ancestor and cannot be removed directly. Removing
a root removes descendants included only through it; subthreads linked
elsewhere stay. Archived threads remain linked and are marked archived;
archiving a thread never changes its Cases.

## Logs

A log entry contains:

- **Category** — free text with suggested defaults such as Summary, Update,
  Decision, Open question, and Next step.
- **Note** — the entry body.
- **Author** — the human owner or an agent, with the author's display name.
- **Source thread** — recorded automatically for agent entries.
- **Created** and **updated** timestamps.

The human owner can add, edit, and delete any entry. An agent can read open
Cases containing its thread and append entries, and can edit entries it wrote.
It cannot change a human entry, link threads, create, archive, or delete Cases,
or see Cases that do not contain its thread. Editing changes the entry in place
and updates its timestamp; there is no separate edit-history view.

## Open the Cases view

Choose **Cases** (a case icon) at the bottom of the sidebar. It opens full-window
for the active Space; the header's close button returns to the chat route Cases was opened from, or the session's remembered thread when opened directly, and opening a Case or returning to the list keeps that route. Cases is the only view—no Threads tab—with **Open** and **Archived** tabs ordered by most recent update. The icon-only Refresh spins while reloading, and each Case card is one full-card link showing name, description, thread count, and latest activity. The start-view card lists up to three recently updated open Cases above recent threads, hidden when none exist.

The Case detail shows a **Cases / Case name** breadcrumb above the Case header
instead of a Cases button. Name and description are read-only by default; on an
open Case, use **Edit details** in the top-right ellipsis menu to edit inline,
then save or cancel. Archived Cases stay read-only. **Archive**, **Restore**,
and **Delete** share that menu with confirmations; the Actions card is gone.
Threads and Logs stack full width, Threads first.

## Archive, restore, and delete

- **Archive Case** records when it was put away and makes it read-only. It does
  not archive linked threads.
- **Restore Case** returns it to the open list and allows changes again.
- **Delete Case** permanently removes the Case, its explicit links, and its
  logs. Confirm first. Linked threads remain unchanged.

## Edge cases

- **Harness slow or offline** — Cases work from the hub's record; new subthreads join later.
- **No threads** — a Case can hold notes on its own.
- **Thread deleted or archived** — deletion removes its links; archiving keeps
  membership and marks the thread archived. Cases and logs stay.
- **Direct and inherited links overlap** — removing the direct link leaves the
  thread included through its ancestor.
- **Case archived during an edit** — the save fails and the page reloads the
  read-only Case.

## Out of scope

- Automatic or agent-created Cases, Case status derived from threads, and
  AI-generated content
- Cross-Space Cases, log edit history, and custom log metadata schemas

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Web routes: `/activity/cases` is the list and `/activity/cases/:caseID` is a
  Case; `/activity` and `/activity/threads` redirect to `/activity/cases`.
- Routes: `GET /v1/cases?space=&view=&limit=&harnessID=&threadID=`, `POST /v1/cases`,
  `GET|PATCH|DELETE /v1/cases/:caseID`, `POST .../archive|unarchive`,
  `POST .../threads`, `DELETE .../threads/:harnessID/:threadID`, and
  `POST|PATCH|DELETE .../logs[/:logID]`. Archived Cases reject link and log
  changes. Thread references resolve in the Case Space and validate atomically.
- DTOs in `@clara/api-contract` are `ClaraCaseSummary`, `ClaraCaseDetail`,
  `ClaraCaseThread`, `ClaraCaseLog`, and `ClaraCaseActor`. Linked threads report
  `explicit` and `inheritedFrom`; authors store kind, ID, and name.
- Data: Cases, explicit links, and logs live in SQLite. Descendant membership is
  computed on every read from `clara_threads.parent_thread_id`. The migration removed
  old auto-created Cases, revisions, steps, summarizer settings, and related
  panel settings without touching threads or messages.
- Reads never wait on a harness. They start a background subthread refresh, at most
  every 30 s per linked thread; `thread.created` below a link refreshes at once. An
  agent in no recorded tree waits up to 5 s for one refresh before it is denied.
- Agent access uses a thread-scoped credential. Tools list and read open Cases
  containing that thread, append logs, and edit the same agent's logs. The hub
  enforces scope from the credential, not from tool arguments.
- Related: [Threads](threads/index.md), [Activity endpoint](threads/activity.md),
  [Panel controls](panel/controls.md), [Capabilities](capabilities.md).

</details>
