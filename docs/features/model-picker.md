# Model picker search and favorites

## Summary

The composer's model picker searches the visible catalog by word prefix and
shows a hub-owned **Favorites** tab. Favorites are shared by every browser
paired to the hub, but the picker only renders copies that are usable for the
current target. Visibility and the Models settings tab remain documented in
[models](models.md).

## User flow

1. Open the model picker from a draft, live thread, new-thread dialog, or Case.
2. Type in the search field. Results narrow from the first character and keep
   their provider groups.
3. Point at or focus a model row, then use its star to add or remove it from
   favorites without selecting the model. A favorited row keeps its star
   visible.
4. Choose the star tab beside the harness tabs to see **Favorites**. Each
   favorite appears once even when several adapters expose the same model.
5. Select a favorite. The picker resolves one ready harness copy, preferring
   the current connection, and stages it through the normal **Done** flow.
6. Unstar a row in the Favorites tab to remove it from the shared list without
   removing the model from its ordinary harness tab.

The Favorites tab is present for one harness and for locked or started threads.
A locked target shows only favorites available on its own harness.

## Core business rules

1. A favorite's identity is exactly
   `(harness kind, provider ID, model ID)`, using trimmed machine IDs rather
   than display names. It never includes the harness connection, adapter,
   device, host, or label.
2. The same triple exposed by several adapters or devices is one favorite and
   renders once. Different harness kinds remain distinct favorites because
   selecting a favorite also determines the harness.
3. Favorites live on the hub in the `model_favorites` table and are read and
   written through `GET` and `PATCH /v1/model-favorites`. They are never stored
   in browser storage.
4. `PATCH` accepts optional `add` and `remove` arrays of triples. Both are
   idempotent and return the updated list, so devices can change different
   favorites without overwriting each other. A hub stores at most 500.
5. The hub stores the triple without contacting an adapter or checking a
   catalog. A favorite stays stored while every copy is offline or hidden.
6. The picker builds availability from enabled, visible models on allowed,
   ready connections. A favorite with no usable copy is omitted while it stays
   stored. A locked target uses only its owning connection.
7. Resolved favorites prefer the current harness connection, then a
   deterministic ready copy. An unlocked draft follows the existing rules for
   switching harnesses; a locked thread cannot leave its harness.
8. Search lowercases and splits fields and queries at separators and
   letter/number boundaries. Every query word must prefix a word in one field.
   Different query words may match different fields. Scattered letters never
   match across a field, across fields, or across concatenated metadata.
9. Search ranks display name above model ID, provider ID, harness label,
   harness kind, and host. Within a provider, stronger matches come first.
   Provider groups with stronger matches move ahead of unmatched groups, which
   disappear. An empty query preserves the pinned order.
10. The picker revalidates favorites each time it opens and when the window
    regains focus. It does not push live changes into a picker left open.
11. A toggle updates the star and every matching copy optimistically. If saving
    fails, the change rolls back and a toast explains the failure.

## Edge cases

- **No favorites yet** — the tab explains that starring a model keeps it there.
- **Favorites loading or failed** — the tab shows a loading state or a retry
  action. A refresh failure keeps the previously loaded favorites visible with
  an inline retry.
- **Favorites exist but none are available** — the tab says so instead of
  claiming there are no favorites.
- **Favorite changed on another device** — the next picker open or window focus
  reflects it.
- **Same triple on several adapters** — ordinary harness tabs still show each
  concrete row. The Favorites tab shows one row and resolves one copy.
- **Model hidden or server-disabled** — it is omitted from the Favorites tab as
  well as ordinary tabs, but the favorite record remains.
- **Search finds no match** — the empty state appears and clearing the query
  restores the full tab.
- **Query with separators or mixed digits** — `gpt5` and `gpt-5` search the same
  words, `gpt` and `5`.

## Out of scope

- Per-device favorite lists, ordering, folders, or syncing favorites through
  the client settings sync categories.
- Live push while a picker remains open.
- Verifying on the hub that a favorited model still exists.
- Changing model visibility or server enablement from the picker.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Hub API: `GET /v1/model-favorites` and `PATCH /v1/model-favorites`
- Contracts: `ClaraModelFavorite`, `ClaraModelFavorites`, and
  `ClaraModelFavoritesUpdate` in `@clara/api-contract`, including the canonical
  triple key helper
- Database: `model_favorites` with primary key
  `(harness_kind, provider_id, model_id)` and `created_at`
- Hub store and route: `src/models/favorites.ts` and
  `src/api/routes/model-favorites.ts`
- Client methods: `client.modelFavorites.get()` and `.update()`; query key
  `queryKeys.modelFavorites`
- Picker search: `src/features/models/model-search.ts` and
  `model-search-groups.ts`
- Favorites: `src/features/models/model-favorites.ts` and
  `use-model-favorites.ts`
- UI: `src/components/chat/model-browser.tsx` and `harness-selector.tsx`
- Existing visibility rules: [models](models.md)
- Related: [composer](chat/composer.md), [settings](settings.md),
  [capabilities](capabilities.md)

</details>
