# Registry behavior

## Summary

Clara resolves adapters, the desktop and terminal interfaces, themes, and future
plugins from registry sources. The hosted `official` source is the default; an optional local `dev` source is for development. The CLI, hub, and panel share one source list.
The official source publishes only completed stable versions and keeps every such version, so a coordinate may pin `@<version>`; `latest` always follows the newest stable release. Prereleases are excluded from the official registry and remain local/dev-only. Published history is separate from local disk retention: after successful installs and updates, old local copies of core, desktop, terminal, and each adapter kind are pruned per package to `install.keepVersions` in the shared config (default 3).

## User flow

1. Run `clara registry list` to see every source, its priority, trust, status, and counts.
2. For a local development store, add a source named `dev` first, in **Store** or
   with `clara registry add dev http://127.0.0.1:8799/v1 --priority 1000 --trusted`
   (pass `--no-check` when no dev server is running yet).
3. Use `clara registry check`, `enable`, `disable`, `set-priority`, and `remove`
   to manage one source. Official cannot be removed or disabled.
4. Install a package with `clara registry install [<registry>/]<provider>/<section>/<product>[@<version>]`, for example `clara registry install clara/adapters/opencode` or `clara registry install themes/aurora`; `clara adapters install <kind>` and `clara interfaces tui install` remain shortcuts. Append `@<version>` to pin any listed adapter, interface, or theme version. `clara update` checks installed components against the newest version across enabled sources, `clara upgrade` installs newer releases, and `clara interfaces desktop|tui upgrade` upgrades one installed interface. When the active latest is lower than an installed version, `clara update` prints a drift hint and `clara upgrade --allow-downgrade` explains the replacement and asks for confirmation (`--yes` for non-interactive use).
5. In the hub panel's **Store**, manage the same sources and read the same
   badges, plus a read-only catalog: one winning row per coordinate across core,
   interfaces, adapters, themes, and plugins, with filters, search, latest and
   current versions, and update badges on core and adapters.
6. On desktop, **Settings → Appearance → Browse themes** previews and imports a
   verified theme into that device's config folder; shadowed themes cannot be
   imported, and browser/PWA clients only use Clara or the active shared theme.
7. With **Theme** sync on, selecting a theme shares its complete active document;
   installed theme libraries stay on each device.
8. Use **Update** on an adapter's card in **Devices** to update from the source
   it recorded at install time.

## Core business rules

1. **One config, shared control surfaces.** `~/.config/clara/config.json` (or
   `$CLARA_CONFIG_DIR/config.json`) holds the sources and optional `install.keepVersions` retention setting. The panel and CLI source
   commands use the hub registry API when the hub is running; when it is down,
   the CLI falls back to the shared `@clara/registry` administration on the same
   file. `clara registry install`, `clara update`, and `clara upgrade` stay local so
   bootstrap and self-upgrade never need a running hub. The hub reloads its
   `RegistrySet` when the file changes. Store's catalog is read-only and never
   installs; install records keep optional registry provenance.
2. **Official is fixed.** `official` is always present and enabled, though its
   priority and trust may change. A higher-priority trusted source may shadow
   it; untrusted sources cannot publish the `clara` provider or its packages.
3. **Verified before use.** Every document is checked against its parent's
   SHA-256 and index signatures when a key is configured. A missing or bad
   signature makes a source `invalid`; no key means `unsigned`. Store lists only
   verified packages and labels a source serving a stale cache.
4. **Section behavior differs.** Adapters use the installer with the resolved
   source; interfaces install `desktop`/`tui`; core installs the resolved
   candidate; themes validate and install as JSON files under
   `<config>/themes/`, auto-detected by desktop (CLI writes the same folder);
   plugins resolve without activating. `clara update` checks and `clara upgrade`
   installs with the same active-source resolution; forward-only by default,
   with explicit confirmation for lower versions. Store shows core and adapter
   versions; others report none. After a successful install or update, local
   installed copies are pruned per package to `install.keepVersions` (default 3):
   the active version is always kept, core also keeps its previous rollback
   version, and the newest remaining versions fill the limit; only version-shaped
   directories are removed, adapter runtime data beside them is untouched, and
   cleanup is best-effort.
5. **The browser never contacts a source.** The hub serves adapter manifests and
   theme bytes over `/v1`, so registry URLs and credentials stay on the hub.

## Edge cases

- **Source unreachable** — the status is `unreachable`; the hub keeps other
  sources and may serve a stale cache. Check the URL, the network, or the dev
  server, then retry.
- **Source invalid** — a schema, hash, or signature failed. Fix or republish the
  source, or remove it.
- **Source unsigned** — the hash chain verified but no key is configured. This
  is expected for hand-built or legacy local sources; `pnpm task release test`
  signs the dev store and updates the existing `dev` source's public key.
- **Dev source missing or disabled** — `pnpm task release test` and `pnpm task registry`
  fail before building or serving; add a `dev` source in **Store** or with
  `clara registry add dev http://<host-ip>:8799/v1 --trusted --no-check`, then retry.
- **Untrusted `clara` packages** — listed as ignored with
  `untrusted-provider-owner`; re-add with `--trusted` only if you trust it.
- **Shadowed package** — a higher-priority trusted source wins the default install/resolve result, while update checks and Store use the newest version across enabled sources and break exact ties by priority. Raise this source's priority or remove the other source to change the default install winner.
- **Ambiguous bare product** — name the provider and section, or pass `--registry`, to pick one coordinate.
- **Adapter cannot update** — its recorded source was removed or disabled. Updates follow the active sources: `clara adapters upgrade` resolves the newest active release, and the panel's **Update** uses the active latest and records that source. Passing `--registry <id>` restricts the update to one configured source; downgrades require confirmation.
- **Installed version newer than active latest** — normal updates stay forward-only, so `clara update` reports the drift instead of offering a downgrade. `clara upgrade --allow-downgrade` prompts with the installed and active versions and their sources before replacing them; non-interactive use needs `--yes`. A newer custom-registry version is never overwritten by an older official release this way unless the user confirms the replacement.
- **Older core version requested** — the registry lists it, but core installs follow the newest stable `core/install.json` projection. Use `clara upgrade --rollback` or pin the desktop or terminal interface version. An explicit downgrade to the active core latest uses `clara upgrade --allow-downgrade`. Successful installs and updates also prune older local copies beyond `install.keepVersions` (default 3 per package) while the official registry still lists every published stable version, so pinning an older adapter, desktop, or terminal release downloads it again; core keeps its active version and previous rollback version, and adapter runtime files beside version directories are never removed by pruning.
- **Theme gallery empty or blocked** — no verified theme is available or the hub
  is unreachable; add a source in **Store**, choose **Refresh**, or import a file.

## Out of scope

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
clara registry install [<registry>/]<provider>/<section>/<product>[@<version>]
clara interfaces desktop|tui install|upgrade [--registry <id>] [--base-url <url>]
clara update [--registry <id>] [--json]        # check-only; --check is an alias
clara upgrade [--registry <id>] [--allow-downgrade] [--yes] [--json] [--no-restart] [--force]
clara upgrade --rollback | --file <archive> --version <v> [--no-restart]
```

From a checkout, `pnpm task release test [channels...]` builds signed host-only test builds into the local `dev` store as prereleases above current live and below the next stable release without serving; after a successful store refresh it keeps only the newest two staging builds under `dist/test-release` and deletes older ones, while failed builds leave staging untouched. `pnpm task registry` serves the existing store at the configured `dev` URL, and `pnpm task registry --build` builds all channels (or a selected subset) and then serves. On Linux the desktop test artifact is the raw `clara-desktop` executable from the checkout or Docker build, matching `pnpm task desktop install`, so a test upgrade uses the system WebKitGTK and keeps the existing pairing; official Linux desktop releases remain AppImages.
The tasks require an existing `dev` source whose URL becomes the store base URL and serve port and stays unchanged, update only the source's public key, and take no `--host` or `--port`; add `--no-check` to `clara registry add dev` before the first `pnpm task registry` because no server is running yet.
`pnpm task registry` binds loopback for a loopback URL or `0.0.0.0` on that port for a concrete non-loopback URL, rejects wildcard hosts and `https://`, warns when serving beyond loopback, reuses a server already serving the store, and fails clearly when the store has not been built.
`pnpm build:adapters` + `pnpm dev:registry` remain legacy. `clara upgrade --registry dev` installs the signed test command (pass `--force` from an unpackaged checkout); official build, check, and deploy remain `pnpm build:registry`, `pnpm check:registry`, and `pnpm task deploy registry`.

Run `pnpm task release status` to compare published artifacts with `origin/main`
and check the registry; `--json`, `--check`, and `--offline` adjust the report.

Release a channel with `pnpm task release <channel> <major|minor|patch>` or
`--version <semver>`; `adapters` bumps only the selected kinds, and `--registry`
dispatches the registry rebuild. The official registry lists every published
stable version and excludes prereleases, which remain local/dev-only; `latest`
follows the newest stable release. Local retention is the optional `"install": { "keepVersions": <positive integer> }` in the shared config, defaulting to 3 when absent or unreadable, with no CLI command yet; after success, `pruneVersionDirectories` prunes core (`<data>/versions`), desktop (`<data>/desktop/versions`), terminal (`<data>/tui/versions`), and each adapter kind (`<data>/adapters/<kind>`) separately, keeping the active version and core's previous version, deleting only version-shaped directories, and ignoring cleanup failures.

A bare product searches every enabled source. An ambiguous match or a missing candidate lists the coordinates and exits non-zero. `--all` lists every candidate with its source, version, priority, and status (`winner`, `candidate`, or `shadowed by <source>`).

| Section      | Behavior                                                               |
| ------------ | ---------------------------------------------------------------------- |
| `adapters`   | Adapter installer with the resolved source; records provenance.        |
| `interfaces` | Desktop app or terminal client.                                        |
| `core`       | `clara registry install` and `clara upgrade`; resolved signed source.  |
| `themes`     | Fetch, validate, and write under `<config>/themes/`; desktop scans it. |
| `plugins`    | Resolve and report; activation unavailable.                            |

Hub API: `GET|POST /v1/registry-sources`, `GET|PATCH|DELETE /v1/registry-sources/:id`, and `POST .../:id/check` manage sources; `GET /v1/registry/catalog?refresh=true` returns the verified catalog and otherwise cache. The panel's **Store** calls these hub routes directly. CLI source commands prefer the hub API and fall back to the shared local core when it is down; `install`, `update`, and `upgrade` remain local. Adapter manifests: `GET /v1/harness/adapters/:kind?registryId=`. Themes: `GET /v1/themes` and `GET /v1/themes/:registryId/:provider/:product/:version/:file`; the browser reads them through `@clara/api-client`.

Cache: the CLI and hub cache verified documents in memory and on disk; the hub may serve an expired cache as `stale`, and removing a source does not uninstall.

Related: [registry architecture](../architecture/registry.md), [harness adapters](harness-adapters.md), [theme](theme.md), [settings](settings.md), [panel](panel/index.md).
</details>
