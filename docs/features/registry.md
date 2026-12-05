# Registry behavior

## Summary

Clara resolves adapters, the desktop and terminal interfaces, themes, and future
plugins from registry sources. The hosted `official` source is the default; an optional local
`dev` source is for development. The CLI, hub, and panel share one source list.
The official source keeps every published version, so a coordinate may pin
`@<version>`; `latest` always follows the newest stable release.

## User flow

1. Run `clara registry list` to see every source, its priority, trust, status,
   and counts.
2. Add a local source with
   `clara registry add dev http://127.0.0.1:8799/v1 --priority 1000 --trusted`.
   The command checks it before saving and warns when it publishes `clara`.
3. Use `clara registry check`, `enable`, `disable`, `set-priority`, and `remove`
   to manage one source. Official cannot be removed or disabled.
4. Install a package with
   `clara install [<registry>/]<provider>/<section>/<product>[@<version>]`, for
   example `clara install clara/adapters/opencode`,
   `clara install clara/interfaces/tui`, or `clara install themes/aurora`.
   Append `@<version>` to pin any listed adapter, interface, or theme version.
5. In the hub panel's **Registry sources** card, add, edit, check, enable,
   disable, or remove the same sources and read the same badges.
6. In **Settings → Appearance → Browse themes**, filter by source and provider,
   preview a theme, and import it. A shadowed theme is shown but not importable.
7. With **Theme** sync on, imported themes and the selection reach other paired
   devices.
8. Open an adapter's row in **Harness → Paired harnesses** to update from the
   source it recorded at install time.

## Core business rules

1. **One config, two surfaces.** `~/.config/clara/config.json` (or
   `$CLARA_CONFIG_DIR/config.json`) holds the sources. `clara registry` and the
   panel write it, and the hub reloads its `RegistrySet` when it changes.
2. **Official is fixed.** `official` is always present and enabled, though its
   priority and trust may change. A trusted source with higher priority may
   shadow it; an untrusted source cannot publish the `clara` provider and its
   packages are ignored.
3. **Verified before use.** Every document is checked against its parent's
   SHA-256 and the index signatures when a public key is configured. A missing or
   bad signature makes the source `invalid`; a source with no key is `unsigned`.
4. **Section behavior differs.** Adapters delegate to the adapter installer with
   the resolved source. The interfaces section installs `desktop` or `tui`. Core
   defers to `clara update` against official; older core versions stay listed,
   but the updater installs the newest stable projection. Themes are downloaded,
   validated, and written under the config directory's `themes/` folder. Plugins
   resolve but do not activate.
5. **The browser never contacts a source.** The hub serves adapter manifests and
   theme bytes over `/v1`, so registry URLs and credentials stay on the hub.

## Edge cases

- **Source unreachable** — the status is `unreachable`; the hub keeps other
  sources and may serve a stale cache. Check the URL, the network, or the dev
  server, then retry.
- **Source invalid** — a schema, hash, or signature failed. Fix or republish the
  source, or remove it.
- **Source unsigned** — the hash chain verified but no key is configured. This is
  expected for `dev`; add a key only if you control the source.
- **Untrusted `clara` packages** — listed as ignored with
  `untrusted-provider-owner`. Re-add the source with `--trusted` only if you
  trust it.
- **Shadowed package** — a higher-priority trusted source wins. Raise this
  source's priority or remove the other source.
- **Ambiguous bare product** — name the provider and section, or pass
  `--registry`, to pick one coordinate.
- **Adapter cannot update** — its recorded source was removed. Add it again or
  reinstall from another source.
- **Older core version requested** — the registry lists it, but `clara update`
  installs the newest stable core. Use `clara update --rollback` to return to
  the previous local command, or pin the desktop or terminal interface version
  instead.
- **Theme gallery empty or blocked** — no verified theme is available, or the hub
  is unreachable. Add a source in the panel, choose **Refresh**, or import a
  theme file instead.

## Out of scope

- The legacy `/release`, `/adapters`, and web-app `/install` endpoints.
- Plugin activation; plugins resolve and report only.
- A second provider or a provider-owned core package.
- A visual registry authoring or publishing UI.
- Deploying the local `dev` source or trusting it by default.

## Technical appendix

<details>
<summary>Commands, coordinates, and endpoints</summary>

```bash
clara registry list
clara registry add <id> <url> [--priority <n>] [--trusted] [--no-check]
clara registry check [id...]
clara registry enable|disable <id>
clara registry set-priority <id> <n>
clara registry remove <id>
clara install [<registry>/]<provider>/<section>/<product>[@<version>]
clara tui install [--registry <id>] [--version <v>]
clara install clara/interfaces/tui
```

From a checkout, build and serve a local source with `pnpm build:adapters` and
`pnpm dev:registry`; build, verify, and deploy the official tree with
`pnpm build:registry`, `pnpm check:registry`, and `pnpm task deploy registry`,
which reruns the build and check before it deploys.

Run `pnpm task release status` to compare published artifacts with `origin/main`
and check the registry; `--json`, `--check`, and `--offline` adjust the report.

Release a channel with `pnpm task release <channel> <major|minor|patch>` or
`--version <semver>`. `adapters` bumps only the selected kinds, and
`pnpm task release all <level>` bumps every channel. Add `--registry` to
dispatch the registry rebuild after the release. The registry lists every
published version; `latest` follows the newest stable release.

A bare product searches every enabled source. An ambiguous match or a missing
candidate lists the coordinates and exits non-zero. `--all` lists every candidate
with its source, version, priority, and status (`winner`, `candidate`, or
`shadowed by <source>`).

| Section      | Behavior                                                            |
| ------------ | ------------------------------------------------------------------- |
| `adapters`   | Adapter installer with the resolved source; records it for updates. |
| `interfaces` | Desktop app or terminal client.                                     |
| `core`       | `clara update` against official; a different version is refused.    |
| `themes`     | Fetch, validate, and write under `<config>/themes/`.                |
| `plugins`    | Resolve and report; activation unavailable.                         |

Panel: `GET|POST /panel/api/v1/registries`,
`GET|PATCH|DELETE /panel/api/v1/registries/:id`, and
`POST .../:id/check`. Adapter manifests: `GET /v1/harness/adapters/:kind
?registryId=`. Themes: `GET /v1/themes` and
`GET /v1/themes/:registryId/:provider/:product/:version/:file`. The browser
reads themes through `@clara/api-client`; the gallery code is
`src/features/theme/theme-gallery.ts` with `theme-gallery-dialog.tsx` and
`theme-gallery-card.tsx`.

Cache: the CLI and hub cache verified documents in memory and optionally on disk;
the hub can serve an expired cache and report the source as `stale`. Removing a
source stops future reads but does not uninstall what it installed.

Related: [registry architecture](../architecture/registry.md),
[harness adapters](harness-adapters.md), [theme](theme.md),
[settings](settings.md), [panel](panel/index.md).

</details>
