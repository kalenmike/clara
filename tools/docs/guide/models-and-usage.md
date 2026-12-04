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
changes the session immediately. If the model has variants, they appear under
**Variant** in the composer's agent menu and are staged with the agent until the
next send. When the session already has a model,
the picker opens with that model's provider at the top and the model first in
its group; choosing another model does not reshuffle the open list.

A conversation stays on its current harness. When you start a new thread in a
directory that more than one connected harness can open, Clara uses the harness
from the newest session in that directory. If there is no usable recent harness,
the picker asks for a harness and model before creating the session.

A new session inherits the most recent model used on the chosen harness. A
harness with no earlier session asks for its default model when the session is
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
cache prices, family, release date, status, and variants.

If the open session has no model or is stored on a hidden model, the composer
shows **Set Model** in red and Send stays disabled until you pick a visible one.
Picking a model does not change the stored session history.

## Read usage

The bar just below a chat's header shows:

- The active agent.
- Input, output, reasoning, and cache tokens.
- Cost in the selected display mode.
- How long ago the session started.

These are server session totals, so older history pages do not reduce them. The
right panel's Info tab has the same detail with message counts, timing, model
limits, and the harness's name, kind, and host details.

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
