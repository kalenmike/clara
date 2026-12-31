---
title: Models and usage
description: Choose visible models, read usage, and estimate missing costs.
sidebar_position: 7
---

# Models and usage

## Pick a model

The composer's model button opens the model window. It lists only models the
server has enabled and that you have not hidden, and the icon beside each model
matches its harness. On a new thread, the icons at the top switch between the
harnesses on that device; a dimmed one is offline. The selected tab has a
primary-color tint, while unselected tabs are separated by subtle dividers. The
model's variants and the harness's modes sit beside the list. Choose **Done** to use your choices from the
next send, or **Cancel** to drop them. When the thread already has a model,
the picker opens with that model's provider at the top and the model first in
its group; choosing another model does not reshuffle the open list.

A conversation stays on its current harness. A new thread uses
the harness you last used in that project. While it is an unsent draft, the
picker offers every connected harness on the same device; use the project button
beside it to change device.

A new thread inherits the most recent model used on the chosen harness. A
harness with no earlier thread asks for its default model when the thread is
created and shows that model in the composer. A model hidden for that harness in Settings is not
inherited. While the thread is an unsent, unsaved draft, you can still
switch both the harness and model; sending or saving the first message fixes the
harness.

## Hide models and providers

Open **Settings → Models**.

1. Choose **All harnesses** or one paired harness. This is a view filter, not a
   default harness.
2. Filter the list with **All**, **Free**, or **Paid**.
3. Expand a provider to see its models.
4. Use a provider switch to show or hide every model from that harness and
   provider.
5. Use a model switch to hide just that model on that harness.
6. **Disable all** hides every provider on one harness. **Enable all** or
   **Show all** restores them.

Each model row shows capabilities, context and output limits, modalities, cost,
cache prices, family, release date, status, and variants. A thread that records
a canonical harness model ID still resolves to its model row, so its name,
limits, and price estimate remain available.

If the open thread has no model or is stored on a hidden model, the composer
shows **Set Model** in red and Send stays disabled until you pick a visible one.
Picking a model does not change the stored thread history.

## Read usage

The bar just below a chat's header shows:

- The active agent.
- Input, output, reasoning, and cache tokens.
- Cost in the selected display mode.
- How long ago the thread started.

These are server thread totals, so older history pages do not reduce them. The
right panel's **Info** tab shows Thread info: the model and harness, then
Context, Cost, Activity, and a folded Details section. Context shows the current
and limit tokens, the percentage used, and a progress bar; hover or tap it
for the model's max output and **Compact context** at the bottom, which
shortens the conversation the model reads and is available while the thread is
idle. Cost shows total tokens and the cache-hit rate, which
compares cache reads with input and cache writes; hover or tap it for input,
output, reasoning, and cache totals. Activity shows the active time, user-prompt turns, and tool calls;
hover or tap it for the average turn time. Details copies the Thread ID, harness
ID, and parent thread ID, and shows how long ago the thread was created and
updated. Choose **Directory** to open **Move location…**, and when saved
history is on, Details also holds **Retained records…**.

### Plan usage

When Clara can read your subscription, a **Usage** accordion appears below
Thread info. It names the plan and shows how much of each limit you have used
and when it resets:

- **Claude Code** — the 5-hour and weekly limits, plus weekly limits for
  individual models when your plan has them.
- **OpenCode Go** — the rolling, weekly, and monthly limits. Sign in to OpenCode
  Console from OpenCode; a Go key added on its own does not report usage.

The numbers refresh when a run finishes. The accordion is hidden when usage is
not available, such as with an API key, or when the thread uses a model from a
different provider.

Each bar turns amber above 70% and red above 85%. Hover or tap a limit for its
exact reset time. When Usage is closed, its header names the most used limit and
its percentage; open it to see the plan.

When a limit is reached and reports a reset time, the limit's details offer
**Notify me when it resets**. The hub keeps one shared reminder for that limit
across sessions and checks it when the reset time arrives, then notifies your
phone through push or your desktop through its system notification once the
limit is usable again, using the notification settings you already have. The
details show **Reminder pending** with **Cancel** while it is set. See
[Notifications](notifications.md) for how the check and delivery work.

The **Files** tab holds the collapsible **Git** accordion above the file tree.
Git opens expanded with a summary that shows the current branch or detached
commit and whether its work is in the base branch, then the base, `↓N behind`
when the base has commits you do not, the linked worktree name, and the primary
remote when configured. It says **No version control exists.** when there is no
repository and offers **Retry** when it cannot be read. When there are changes,
a total bar compares the base branch with your working tree, including staged,
unstaged, and untracked files, and shows only the added and removed line
totals; the **Files** section lists the changed files. **Commits** sits below
the bar as a collapsed sub-accordion that appears only when it has something to
list, shows its count, and lists up to ten commits since the base branch. The
**Related** tab holds **Artifacts**, **Links**, **Cases**, and **Notes**.
The **Activity** tab holds **Tool Calls**, **Sub-agents**, and **Plan**.
Tool Calls lists commands and tool calls; select one to open it in the
conversation. A call the agent moved to the background stays **running** until
it ends, when the harness reports background work; Claude Code does.

## Reported and estimated cost

**Settings → Preferences → Cost display** has one switch: **Estimate missing
costs**.

Clara always shows a reported cost above zero. When the reported cost is zero,
turning the switch on first uses an estimate from the harness and then derives
one from the model's prices. Estimates are marked with `~` and use the same
price entries as the Models tab, including context tiers.

When estimating is on but Clara has no price or model information for usage,
the right sidebar's **Thread info** shows **Unavailable**. Conversation footers
hide the cost instead. An explicit zero price is a valid `~$0.00` estimate; a
model with no price entries is not.

## Related

- [Settings](settings.md)
- [Chat and approvals](chat.md)
- [Self-hosting configuration](self-hosting/configuration.md)
