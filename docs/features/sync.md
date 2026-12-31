# Client settings sync

## Summary

Paired devices can share a small set of non-secret preferences through the Clara
hub. Each device chooses which categories, and which isolated single settings, it
syncs from **Settings → Sync**; the hub stores the values over the end-to-end
encrypted connection and wins when a device disagrees. The hub panel gates the
feature and sets how often clients check, and the Sync tab itself is never
synchronized. See [connection](connection.md) for pairing and
[E2EE](../architecture/e2ee.md) for the transport.

## User flow

1. Pair Clara with a hub over the relay or its local WebSocket; direct HTTP mode
   has no sync because there is no hub to store the values.
2. Open **Settings** and choose the **Sync** tab; see [settings](settings.md).
3. Turn on the categories this device should share: **Theme**, **Preferences**,
   **Models**, **Notifications**, or **Spaces**. The separate **Single setting**
   section can share **Orchestrator mode** on its own.
4. The first time a category is turned on, Clara pulls the hub's copy: existing
   hub values win and keys the hub lacks are filled from this device.
5. Change a synced setting normally. Clara writes local storage immediately,
   pushes the changed key shortly after, and selecting a theme shares that one
   active theme document. Installed theme files stay on their device.
6. Leave Clara open. Every 30 seconds by default, each device asks only for the
   namespace revision and pulls the full snapshot only when that revision moved.
7. An admin can change the cadence or turn sync off in the hub panel; see
   [panel controls](panel/controls.md). Turning it off hides the Sync tab and
   rejects sync requests.
8. The Sync card shows the cadence, the last successful sync, any error, and
   **Sync now**.

## Core business rules

1. **Only non-secret preferences.** The server namespace rejects credential-like
   keys and is plaintext in SQLite. Pairing data, passwords, tokens, push
   endpoints, drafts, and message content never travel through it.
2. **The choice is per device, and hub values win.** `clara.sync` stores the
   enabled categories, enabled isolated settings, the last applied revision, and
   unsynced keys on this client; it is never uploaded, so two devices can sync
   different choices. First enable adopts the server: the choice pulls before it
   turns on, an existing server value is applied, a key the hub lacks is filled
   from this device, and a failed pull leaves the choice off. A later pull applies
   the hub's values, a push conflict applies the value the hub already has and
   drops the losing local batch, and disabling a choice stops applying and pushing
   but leaves the stored namespace intact.
3. **Check first, pull only when needed.** Local changes are pushed after a short
   debounce. The periodic timer sends `sync.check`, which returns only the
   namespace revision; the full `sync.pull` happens only when the revision moved.
   Reconnects, visibility resume, and **Sync now** follow the same rule. The panel
   owns the gate and cadence: `sync.enabled` hides the feature everywhere and
   makes the hub reject sync with `disabled`, while `sync.intervalMs` is the check
   cadence (30 seconds by default), broadcast with the status to every client.
4. **Records move whole and per harness.** **Models** carries `clara.hiddenModels`;
   **Preferences** carries the v2 per-harness `clara.defaultAgent` and
   `clara.lastAgent` records plus flat `clara.costDisplay`, `clara.inboxDimAfter`,
   and `clara.verbosity` values. A local toggle rewrites one group, a pull
   replaces it whole, v1 values are rejected, and an agent chosen on one harness
   never applies to another. Notifications sync only sounds, UI sounds, volume,
   per-state switches, and the desk idle window, while permission, the desktop
   switch, and push subscriptions stay local; see [notifications](notifications.md).
5. **One active theme, not the library.** **Theme** carries `clara.theme` mode
   and one `clara.activeTheme` document (id plus complete validated name, radius,
   and light/dark/Markdown tokens). Selecting a theme replaces the hub's active
   document; other devices apply and cache it without needing its file. Installed
   theme folders stay device-local and are never synchronized or wiped.
6. **Spaces and isolated choices.** The pinned Spaces are one ordered value that a
   pull replaces whole. Only pinning, unpinning, reordering, or opening an unpinned
   Space writes it; a pull never writes back. A remote active Space updates the
   remembered value and never moves the current screen. The isolated **Orchestrator
   mode** setting, `clara.orchestratorMode`, never changes a category.

## Edge cases

- **Not connected** — the Sync tab stays visible but disabled until the hub
  transport is open, and no client can reach the hub.
- **Admin changes sync** — disabling updates clients, hides the tab, stops the
  engine, and keeps the stored namespace and choices; a cadence change reschedules
  checks and reaches new pairings in the initial hub status.
- **Unknown revision** — a client with no remembered revision pulls once to
  establish its cache before relying on revision checks.
- **Page reload** — the saved revision avoids an unnecessary full pull, and any
  keys recorded as dirty are pushed before the revision check.
- **Offline edits** — local changes are marked dirty while offline. Reconnecting
  pushes them with the remembered revision; if another device wrote first, the
  conflict snapshot wins.
- **Invalid server value** — the value is not applied, and the local usable value
  is pushed so the namespace can heal.
- **Model visibility conflict** — a pull replaces the entire per-harness hidden
  model group; individual toggles from the losing device are not merged.
- **Pins that differ here** — an open Space unpinned elsewhere stays visible while
  open, and a pinned Space this device has not loaded triggers one list refresh.
- **Upgrade from Project** — that choice becomes **Spaces** with one full pull.
- **Theme conflicts** — only the active document is shared, so a pull replaces
  the active selection while local libraries stay untouched; deleting the active
  local theme switches to Clara and shares that selection. Browser/PWA clients
  show only Clara or the cached active shared theme and never save files. Over
  the 64 KB hub limit or schema limit the client refuses the value and keeps
  local files.
- **Missing or extra keys in a choice** — a key the hub lacks is filled from the
  first enabled device, and keys for choices this device did not enable are
  ignored.

## Out of scope

- A namespace picker, group management, or per-device namespaces
- A conflict-resolution UI or a history of prior values
- Syncing credentials, pairing payloads, drafts, or message content
- Deleting server entries from the web UI
- Syncing browser notification permission or push subscriptions; per-client cadence overrides

## Technical appendix

<details>
<summary>Protocol, categories, and references</summary>

- Actions: `sync.check`, `sync.pull`, `sync.push` (default namespace `default`)
- States: `sync.revision`, `sync.snapshot`, `sync.error` (`invalid`,
  `too_large`, `conflict`, `disabled`, `storage`)
- Check result: `{ namespace, revision }`; snapshot:
  `{ namespace, revision, entries: [{ key, value, updatedAt }] }`
- Categories and keys:
  - Theme: `clara.theme` mode and `clara.activeTheme` document; local
    `clara.colorTheme`, `clara.installedThemes`, and legacy `clara.customThemes`
    migration are not synced; see [theme](theme.md)
  - Preferences: `clara.defaultAgent`, `clara.lastAgent` (both v2, per harness),
    `clara.costDisplay`, `clara.inboxDimAfter`, `clara.verbosity`
  - Models: `clara.hiddenModels` (v2, per harness); see [models](models.md)
  - Notifications: `clara.notifications` (sounds, UI sounds, volume,
    `soundKinds`, `deskIdleMs` only)
  - Spaces: `clara.activeSpaces` (ordered, max five), `clara.lastSpace`
  - Single setting: Orchestrator mode: `clara.orchestratorMode`
- Per-client state: `clara.sync` with `{ categories, standalone, revision, dirty }`;
  never uploaded
- Interval: `DEFAULT_SYNC_INTERVAL_MS` 30 s, `MIN_SYNC_INTERVAL_MS` 5 s,
  `MAX_SYNC_INTERVAL_MS` 15 min
- Hub API: `PUT /v1/sync` with `{ enabled, intervalMs }` (`intervalMs` 5000–900000);
  controls return `sync: { enabled, intervalMs }`; the panel Network view and
  `clara network sync [on|off] [--interval <seconds>]` call it through the hub API
- Tables: `client_storage` and `client_storage_revisions`
- Limits: 100 entries per push, 64 KB per value, 500 live entries, 1 MB per
  namespace; a device keeps up to 20 installed theme files, and the active
  document is bounded by the theme schema limits
- Health: the panel storage card shows sync counts and bytes, never keys or values

Related: [settings.md](settings.md), [models.md](models.md), [theme.md](theme.md),
[notifications.md](notifications.md), [panel controls](panel/controls.md),
[connection.md](connection.md), [E2EE](../architecture/e2ee.md).
</details>
