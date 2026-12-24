---
title: Models and usage
description: Choose visible models, read usage, and switch cost display modes.
sidebar_position: 7
---

# Models and usage

## Pick a model

The composer's model control opens the model picker. It lists only models the
server has enabled and that you have not hidden. The harness selector at the top
shows OpenCode, Claude Code, and Pi; a harness with no connected adapter is
disabled, and the icon beside each model matches its harness. Choosing a model
changes the thread immediately. If the model has variants, they appear under
**Variant** in the composer's settings menu and are staged until the next send. When the thread already has a model,
the picker opens with that model's provider at the top and the model first in
its group; choosing another model does not reshuffle the open list.

A conversation stays on its current harness. When you start a new thread in a
directory that more than one connected harness can open, Clara uses the harness
from the newest thread in that directory. If there is no usable recent harness,
the picker asks for a harness and model before creating the thread.

A new thread inherits the most recent model used on the chosen harness. A
harness with no earlier thread asks for its default model when the thread is
created and shows that model in the composer. A model chosen in the picker wins
over inheritance, and a model hidden for that harness in Settings is not
inherited either. While the thread is an unsent, unsaved draft, you can still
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
for the model's max output. **Compact context** below it shortens the
conversation the model reads, and is available while the thread is idle. Cost shows total tokens and the cache-hit rate, which
compares cache reads with input and cache writes; hover or tap it for input,
output, reasoning, and cache totals. Activity shows the active time, user-prompt turns, and tool calls;
hover or tap it for the average turn time. Details copies the Thread ID, directory, harness
ID, and parent thread ID, and shows how long ago the thread was created and
updated. It also holds **Move location…** and, when saved history is on,
**Retained records…**.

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
exact reset time. When Usage is closed, its header shows the plan and its most
used limit.

The Info tab also holds the collapsible **Git** and **Tool Calls** accordions.
Git opens expanded with a summary above its **Changes** and **Commits**
sub-accordions, which start collapsed and each show a count and scroll past ten lines.
The summary shows the current branch or detached commit and whether its work is
in the base branch, then the base, `↓N behind` when the base has commits you do
not, the linked worktree name, and the primary remote when configured. It says **No version control exists.**
when there is no repository and offers **Retry** when it cannot be read.
**Changes** always compares the base branch with your working tree, including
staged, unstaged, and untracked files. **Commits** lists up to ten commits
since the base branch. Each sub-accordion appears only when it has something to
list. Tool Calls lists commands and tool calls; select one to open it in the
conversation. A call the agent moved to the background stays **running** until
it ends, when the harness reports background work; Claude Code does.

## Actual or estimated cost

**Settings → Preferences → Cost display** has two modes:

- **Actual** shows the amount reported by the server.
- **Estimated** derives the cost from model prices and marks it with `~`.

The estimate uses the same price entries as the Models tab, including context
tiers.

## Related

- [Settings](settings.md)
- [Chat and approvals](chat.md)
- [Self-hosting configuration](self-hosting/configuration.md)
