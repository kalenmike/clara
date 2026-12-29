---
title: Case management
description: User-created collections of threads and notes for tracking work across conversations.
---

# Case management

## Summary

A **Case** groups threads that belong to the same piece of work and holds a log
of deliberate notes about it. The hub owns Cases, their thread links, and their
logs. Cases are always available; they have no settings, background work, or
automatic lifecycle.

A Case starts when someone creates it and ends when it is deleted. Archiving
puts it away without touching its threads. Only two lifecycle states exist:
open and archived.

## User flow

1. Open **Activity → Cases** for the active Space, or use **Add to case** in the
   thread's **Cases** sidebar tab.
2. Create a Case with a name and optional description. A Case can start with no
   threads.
3. Link threads explicitly. A thread can belong to several Cases, across
   Projects in the same Space. Linking a thread automatically includes all of
   its subthreads.
4. Add log entries with a category and a note. Both humans and agents can author
   entries; each entry records who wrote it and when it was last changed.
5. Archive a Case when it no longer needs attention. Restore it before making
   changes again. Delete it to remove the Case and its logs.

The Cases list defaults to open Cases and has an Archived view. A thread's
**Cases** sidebar tab lists its Cases and offers Add to case.

## Core business rules

1. **Nothing creates or updates a Case automatically.** Creating a Case, linking
   or removing a thread, and writing a log are explicit actions. Thread activity
   does not create Cases, summaries, plans, or status changes.
2. **Cases own their record, links, and logs only.** Archiving or deleting a
   Case never archives or deletes threads. Deleting a thread removes its links
   but keeps Cases and logs. Removing a link never removes a thread.
3. **Thread membership follows explicit links and the thread tree.** Only direct
   links are stored. A linked thread includes every current descendant. A
   subthread created later appears automatically. A thread linked directly and
   also included through an ancestor stays linked if the direct link is removed.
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

The thread picker searches the Case's Space across Projects and harnesses. It
shows which subthreads will be included before linking. A thread can be linked
directly even when an ancestor already includes it; the direct link is then kept
independently.

The Case page shows explicit links as roots with their included descendants
underneath. An inherited thread shows the ancestor that includes it and cannot
be removed directly. Removing a root removes the descendants that are included
only through it. Subthreads already linked elsewhere stay in the Case.

Archived threads remain linked and are marked as archived. Archiving a thread
never changes its Cases.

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
or see Cases that do not contain its thread.

Editing changes the entry in place and updates its timestamp. There is no
separate edit-history view.

## Open the Cases view

Choose **Activity** from the sidebar and select **Cases**. The list follows the
active Space. **Open** shows current Cases; **Archived** shows put-away Cases.
Cases are ordered by most recent update.

Each card shows the Case name, description, number of included threads, and its
latest activity. The Case page contains the editable name and description, the
thread tree, and the log timeline.

## Archive, restore, and delete

- **Archive Case** records when it was put away and makes it read-only. It does
  not archive linked threads.
- **Restore Case** returns it to the open list and allows changes again.
- **Delete Case** permanently removes the Case, its explicit links, and its
  logs. Confirm first. Linked threads remain unchanged.

## Edge cases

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
- Routes: `GET /v1/cases?space=&view=&limit=&harnessID=&threadID=`, `POST /v1/cases`,
  `GET|PATCH|DELETE /v1/cases/:caseID`, `POST .../archive|unarchive`,
  `POST .../threads`, `DELETE .../threads/:harnessID/:threadID`, and
  `POST|PATCH|DELETE .../logs[/:logID]`. Archived Cases reject link and log
  changes. Thread references resolve in the Case Space and validate atomically.
- DTOs in `@clara/api-contract` are `ClaraCaseSummary`, `ClaraCaseDetail`,
  `ClaraCaseThread`, `ClaraCaseLog`, and `ClaraCaseActor`. Linked threads report
  `explicit` and `inheritedFrom`; authors store kind, ID, and name.
- Data: Cases, explicit links, and logs live in SQLite. Descendant membership is
  computed from the current thread tree and never stored. The migration removed
  old auto-created Cases, revisions, steps, summarizer settings, and related
  panel settings without touching threads or messages.
- Agent access uses a thread-scoped credential. Tools list and read open Cases
  containing that thread, append logs, and edit the same agent's logs. The hub
  enforces scope from the credential, not from tool arguments.
- Related: [Threads](threads/index.md), [Activity](threads/activity.md),
  [Panel controls](panel/controls.md), [Capabilities](capabilities.md).
</details>
