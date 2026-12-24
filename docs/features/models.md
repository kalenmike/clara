# Model visibility

## Summary

The Models tab controls which providers and models appear in the reply
composer. It also shows each model's capabilities, limits, pricing, cache
prices, and variants so people can decide what to keep.

## User flow

1. Open **Settings → Models**.
2. Choose **All harnesses** or one paired harness. Settings is not scoped to a
   Project or Location, so this is a catalog filter, not a default harness.
3. Filter the list between **All**, **Free**, and **Paid** models.
4. Provider sections start collapsed. Click a provider name or chevron to see
   its models.
5. Use the switch on a provider row to show or hide every model from that
   harness and provider.
6. Use the switch on a model row to hide just that model on that harness.
7. Read the detail row under each model for capabilities, context and output
   limits, input and output modalities, cost, cache prices, family, release
   date, status, and variants.
8. Use **Disable all** to hide every provider on one harness at once, or
   **Enable all** / **Show all** to restore that harness.
9. Open the composer's **Model and settings** modal. An unsent draft shows one
   icon tab for each harness on its Device; a started thread shows only its own
   harness, with a lock. Every row carries its harness icon and omits hidden
   models. Below the list are the current model's variants, the harness's modes
   or agents, and its read-only subagents.
10. A draft's list starts on its own harness; **All** lists every ready one.
    Search matches model, provider, harness, and host.
11. The picker pins the selected model's provider and model at the top. If the
    thread has no model or its model is hidden, **Set Model** turns red and
    Send stays disabled until a visible model is chosen.

## Core business rules

1. Provider and model choices are stored per harness under
   `clara.hiddenModels` as
   `{ version: 2, harnesses: Record<harnessID, { providers, models }> }`.
   The whole group syncs through the **Models** category, never as individual
   provider or model keys. There is no v1 reader.
2. Hiding a provider hides all of its models on that harness only. Individual
   model choices are kept separately, so showing the provider again restores
   them.
3. While a provider is hidden, its model switches are disabled. The provider
   switch is the way back.
4. Only models the server reports as enabled are listed and can be made visible.
   A server-disabled model never returns to the composer just because its local
   switch is on.
5. A model is **Free** when every cost tier has zero input, output, cache read,
   and cache write prices. An empty cost list is also free. Any positive price
   makes the model **Paid**. The **Cost display** setting uses these same price
   entries, including context tiers, when it estimates usage.
6. Hidden models disappear from the composer picker and the Variant section on
   that harness; new or forwarded threads do not inherit a hidden model.
7. A thread with no model, or one already stored on a hidden model, opens
   with **Set Model** in red. Send stays disabled until the person picks a
   visible model. The stored model is not changed until then. A new thread
   asks the adapter for the harness default at creation, so it normally arrives
   with a model already attached.
8. A harness that is not on the draft's Device is hidden. One that is there but
   offline, or whose adapter is connected while the harness does not answer, is
   dimmed and says why; it cannot be selected. A kind is ready while any of its
   adapters is, and their rows stay distinct.
9. A live thread keeps its exact owning harness until fork handoff arrives.
   An unsent draft offers every ready harness on its Device.
10. The picker pins the selected model when it opens: its provider group moves
    to the top, and that adapter's model moves to the first row of the group.
    The rest of the list keeps provider-ID order and the catalog's model order.
    Selecting another model does not reorder the open picker.
    It also keeps the modal open, so its variant can be set; selecting the model
    in use, **Done**, or Esc closes it. Switching harness closes it because the
    draft is recreated.
11. A harness with no saved entry starts fully visible. Pairing a new harness
    never copies another harness's visibility.

## Edge cases

- **Storage unavailable** — private browsing or blocked storage keeps the group
  in memory for the current tab and returns to everything visible after reload.
- **Catalog still loading** — the card names the harness and reports that its
  models are loading instead of claiming the list is empty.
- **Catalog request fails** — that harness section shows the error and a retry
  action; other harnesses keep rendering.
- **Filter has no matches** — the section names the harness and explains that no
  free or paid models are available for that filter.
- **Every model hidden** — the section offers **Show all**, and the composer
  picker shows its empty state and points back to Settings → Models.
- **Current harness offline** — a started thread shows its harness as offline and
  the list explains that models load when it reconnects. A draft opens on the
  only other ready harness, or on **All** when there are several.
- **Two adapters share a provider and model** — both rows remain, keyed by
  harness, so choosing one cannot silently move the thread to the other host.
- **Canonical or removed model reference** — a canonical model ID resolves to
  its alias catalog row; removed IDs are harmless and disappear naturally. **Enable all** clears them too.
- **Provider list unavailable** — the card falls back to the provider ID as its
  heading while the model list still works.
- **Host-prefixed OpenCode provider** — the `opencode` provider always shows as
  **OpenCode**, even when the server prefixes its name with the host name.
- **Hidden model on an old thread** — history, thread cards, and token usage
  stay intact; only the composer's attached model and picker change.
- **Thread model cleared** — the composer shows **Set Model** in red and blocks
  sending rather than letting the harness choose a model.
- **No harness default** — a new thread whose harness reports no default opens
  with the same **Set Model** state and requires a choice before sending.
- **Visibility sync conflict** — the whole per-harness group is replaced by the
  hub's snapshot. Individual toggles are never merged across devices.
- **Server-disabled model** — it is omitted from the settings list and cannot be
  selected in the composer.
- **Two harnesses share a provider or model ID** — visibility stays independent.

## Out of scope

- Installing, authenticating, enabling, or editing providers.
- Per-model sync switches or merging individual visibility changes across
  devices.
- Automatically switching a hidden thread to a fallback model.
- Hiding historical messages, token usage, or thread metadata that mention a
  hidden model.
- Reordering providers by hand or pinning models other than the thread's
  selected model.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route: `/settings` with the **Models** tab
- Storage: `clara.hiddenModels` with
  `{ version: 2, harnesses: Record<harnessID, { providers: string[], models: string[] }> }`
- Model key: `<providerID>/<modelID>` within one harness group
- Visibility module: `src/features/models/visibility.ts`
- React hook: `src/features/models/use-model-visibility.ts`
- Settings card: `src/components/settings/models-card.tsx`,
  `src/components/settings/model-provider-row.tsx`, and
  `src/components/settings/model-details.tsx`
- Composer filtering: `src/components/chat/model-picker.tsx`,
  `src/components/chat/harness-model-dialog.tsx`,
  `src/components/chat/harness-selector.tsx`,
  `src/components/chat/thread-settings-section.tsx`, and
  `src/components/chat/composer.tsx`
- Harness catalogs and icons: `src/features/models/harness-models.ts`,
  `src/features/models/use-harness-models.ts`, and
  `src/components/harness/harness-icon.tsx`
- Case start picker: `src/components/chat/new-thread-model-dialog.tsx`
- Model state and picker order: `src/features/models/thread-model.ts` and
  `src/features/models/picker-order.ts`
- Thread inheritance: `src/features/threads/use-start-thread.ts` and
  `src/features/threads/use-forward-message.ts`
- Sync field: Models in `src/features/sync/fields.ts`
- Catalog queries: `client.model.list()` and `client.provider.list()`
- Related: [settings](settings.md), [composer](chat/composer.md),
  [threads](threads/index.md), [sync](sync.md),
  [capabilities](capabilities.md)

</details>
