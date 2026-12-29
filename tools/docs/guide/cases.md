---
title: Cases
description: Group related threads and keep notes about work you want to track.
sidebar_position: 4.5
---

# Cases

A Case is a collection of threads about the same piece of work, with a shared
log for notes. Use one to keep several research threads together, track parts of
a larger feature, or park something that is not ready to continue.

Cases belong to a Space. They live on the hub, so every paired device sees the
same threads, descriptions, and logs.

## Create a Case

Choose **Activity** from the sidebar and open **Cases**, or open the **Cases**
tab in a thread's right sidebar and choose **Add to case → Create new Case**.

1. Choose **New case**.
2. Enter a name and an optional description.
3. Choose **Create case**.

The Case starts in the active Space with no threads. You can add threads now or
later. Creating a Case never starts a thread or changes one.

## Link threads

Open a Case and choose **Link threads**. Search for threads in the same Space;
they can come from different Projects and harnesses. Select one or more and
confirm.

A thread can belong to several Cases. The same **Add to case** action is
available in the thread's **Cases** sidebar tab. That action can link the thread
to an existing Case or create a new Case containing it.

Linking a thread automatically includes all of its subthreads, including
subthreads created later. The Case page shows those subthreads under the thread
they came from. You can remove a thread you linked directly. Removing it also
removes subthreads that were included only through it. A subthread that was
linked to the Case separately stays.

Archiving a thread does not remove it from its Cases. It stays listed and is
marked as archived.

## Write logs

The **Logs** section has a short form for a category and note. Suggested
categories are **Summary**, **Update**, **Decision**, **Open question**, and
**Next step**. You can type another category.

Choose **Add log** to save the entry. The entry shows its category, author, and
when it was written. Choose **Edit** to change its category or note, or **Delete**
to remove it. Editing updates the entry in place.

Agents working in a linked thread can also add entries when their harness has
the Case tool. Their entries show the agent's name and a link to the source
thread. You can edit or delete any entry; an agent can change only entries it
wrote.

## Connect an agent

An agent must be given a credential for one thread before it can read or write
Case logs. On the hub host, run:

```bash
clara cases agent-token create --harness <harnessID> --thread <threadID> --name "Build agent"
```

The command prints the token once. Give it to the agent's MCP configuration as
`CLARA_CASE_TOKEN` and run the `clara-case-mcp` command provided by
`@clara/api-mcp`. The agent can then list open Cases containing that thread,
read them, append entries, and edit its own entries. It cannot see other Cases
or change links and Case records. Revoke the credential with
`clara cases agent-token revoke <tokenID>`.

## Archive, restore, or delete

- **Archive** puts a Case in the **Archived** list and makes it read-only. Its
  threads are not archived.
- **Restore** returns an archived Case to the open list and allows changes
  again.
- **Delete** removes the Case, its thread links, and its logs. The threads
  themselves stay. This cannot be undone.

## Find your Cases

**Activity → Cases** follows the active Space. **Open** shows current Cases and
**Archived** shows Cases you put away. Cases are ordered by recent activity.

Each card shows the Case name, description, and how many threads it includes.
Open a card to see its threads, logs, and full description. The **Cases** tab
in a thread's right sidebar shows every Case containing that thread, with its
description, counts, and a link to open it. **Add to case** in that tab links
the thread to another Case or creates one containing it.

## What Cases do not do

Cases do not summarize conversations, copy plans, track completion, or infer
status from thread activity. Nothing is created or updated automatically except
the inclusion of a linked thread's subthreads. A thread never changes its plan,
archive state, or contents because it belongs to a Case.

## Related

- [Spaces and threads](spaces-and-threads.md)
- [Chat and approvals](chat.md)
- [Settings](settings.md)
