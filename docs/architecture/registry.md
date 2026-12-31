# Registry

The Clara registry is a set of static, signed documents that describe the
command, the desktop and terminal interfaces, harness adapters, plugins, and
themes. The CLI,
the hub, and the registry site share one implementation in the
`@clara/registry` package; the hosted site in `apps/registry` generates the
canonical tree from release artifacts. Nothing in the CLI or hub re-implements
the hash chain, the signatures, or the resolution rules.

## Sources, providers, sections, and packages

A **registry source** is one base URL that serves a `v1` tree. Two source ids are
built in:

| Source     | Kind   | Base URL                               | Notes                                                         |
| ---------- | ------ | -------------------------------------- | ------------------------------------------------------------- |
| `official` | hosted | `https://registry.kalenmichael.com/v1` | Always configured and enabled; cannot be removed or disabled. |
| `dev`      | local  | `http://127.0.0.1:8799/v1` (example)   | Optional; URL is developer-configured; never deployed.        |

A **provider** owns packages. The only provider today is `clara` (display name
**Clara**). `core` is provider-less; every other section requires a provider. A
**section** groups packages by kind:

- `core` — the `clara` command and its installer projection.
- `interfaces` — desktop shells and terminal clients; currently `desktop` and
  `tui`.
- `adapters` — harness adapters; currently `opencode`, `claude`, `pi`, `antigravity`, and `codex`.
- `plugins` — plugin packages. They resolve and report, but activation is not
  available yet.
- `themes` — theme packages that add palettes to Clara Settings.

A **package** is one product in one section, identified by the coordinate
`<provider>/<section>/<product>`. A **package manifest** lists that product's
versions; a **version manifest** lists the artifacts, install script, theme
files, or plugin entries for one version. A query may name a source, provider,
section, product, and version:

```text
product
section/product
provider/section/product
registry/provider/section/product
```

## Wire layout (`@clara/registry` v1)

Every document carries `schemaVersion: 1`. Under a source base (`…/v1`) the tree
is:

```text
index.json                                  signed master index
index.json.sig
core/index.json                             signed core section index
core/index.json.sig
<providers-section>/index.json              section -> provider index refs
providers/<provider>/index.json             provider metadata -> section refs
providers/<provider>/<section>/index.json   provider-scoped package refs
core/<product>/index.json                   core package manifest -> versions
<...>/<product>/<version>.json              version manifest -> artifacts
```

A section index has two shapes:

- top level for `core`: `packages: { [product]: ref }`;
- top level for any other section: `providers: { [provider]: ref }`;
- provider-scoped package list: `provider` plus `packages: { [product]: ref }`.

Every parent reference is `{ url, sha256 }`. The SHA-256 covers the exact child
bytes, and URLs may be absolute or relative to the parent document. Parsers throw
`RegistryValidationError` with a field path on malformed input.

Artifact and file shapes:

```ts
type RegistryArtifact = { url: string; sha256: string; size: number }
type RegistryInstallScript = { url: string; sha256: string; size?: number }
type RegistryThemeFile = {
  file: string
  sha256: string
  id?: string
  name?: string
  variant?: 'light' | 'dark'
}
type RegistryPluginEntry = {
  id: string
  name?: string
  target?: string
  url: string
  sha256: string
  size?: number
}
```

Provider metadata is `{ id, name, homepage?, publicKey? }`.

## Config

The CLI, hub, and panel share one file: `~/.config/clara/config.json`, or
`$CLARA_CONFIG_DIR/config.json` when the config directory is overridden. The
schema is:

```json
{
  "schemaVersion": 1,
  "registries": {
    "official": {
      "url": "https://registry.kalenmichael.com/v1",
      "priority": 100,
      "trusted": true,
      "enabled": true
    }
  },
  "install": {
    "keepVersions": 3
  }
}
```

Each source stores `url`, `priority`, `trusted`, `enabled`, and optionally
`publicKey`. Reading the file seeds the `official` source atomically when it is
missing; the file is written with mode `0600` and its directory with `0700`. An
invalid document, unknown schema version, bad source id, bad URL, non-integer
priority, non-object `install`, or non-positive/non-integer `keepVersions` is
rejected with a `RegistryConfigError` that names the file.

`install` is optional. `install.keepVersions` is a positive integer that bounds
local installed-version retention, defaulting to `3` when the section, the
setting, or the config file is absent or unreadable. `readInstallKeepVersions`
reads it without seeding or rewriting the file and falls back to `3` on a
missing or invalid config; `installKeepVersions` resolves the value from an
already loaded config. There is no CLI command for this setting yet, and
rewriting the config for source changes preserves it.

URL rules:

- HTTPS is required, except HTTP is allowed for loopback hostnames and IP
  literals on loopback, private (RFC1918), link-local, Tailscale/CGNAT
  (`100.64.0.0/10`), and IPv6 ULA/link-local ranges; public HTTP, wildcard
  addresses such as `0.0.0.0`, and ordinary non-local HTTP hostnames are
  rejected;
- credentials, query strings, and fragments are rejected;
- trailing slashes are removed, and `normalizeRegistryBaseUrl` appends `/v1`
  when the path does not end there.

`official` is always present and enabled even if the file omits it. A release
build bakes an Ed25519 public key into the command and injects it into
`official` for verification without persisting it; `CLARA_RELEASE_PUBLIC_KEY`
supplies the key for a checkout or a custom build. The CLI, hub, release
manifest, and adapter update paths read the baked key through a static
`process.env.CLARA_RELEASE_PUBLIC_KEY` reference so Bun `--define` inlines it
into compiled binaries. On a release build, `clara registry check official`
reports `signed yes`; a local checkout build stays unsigned until the key is
set.

## Hash chain and signatures

```text
signed master index
  -> section index
  -> provider index
  -> provider-scoped package list
  -> package manifest
  -> version manifest
  -> artifact / theme / plugin / install script
```

- Every child is checked against its parent's SHA-256 reference.
- `index.json.sig` and `core/index.json.sig` are detached Ed25519 signatures
  over the exact JSON bytes, base64 encoded.
- Public keys may be PEM or base64 SPKI. The key is stored in
  `registries.<id>.publicKey` and may also come from the source's provider
  metadata.
- When a source has a key, a missing or bad signature makes the source
  `invalid`. A source without a key loads normally and is reported as
  `unsigned`.
- `official` is signed when its configured key is present. The installer
  projection `core/install.json` has its own signature because the shell
  installer reads it directly.
- Artifact bytes are verified when downloaded, not while an index loads, so a
  full registry load does not download every artifact.

The checksums and signatures protect transport integrity, not publisher
identity beyond the configured key. A source you add without a key is trusted
only because you added it.

## Priority, trust, and shadowing

- Provider `clara` is owned by source `official`.
- An untrusted source that publishes provider `clara` has those packages
  reported as `ignored` with reason `untrusted-provider-owner`.
- A trusted source may shadow `clara`; higher `priority` wins for the default
  install/resolve winner.
- Ties prefer `official`, then the lexicographically smaller source id.
- Update checks and the verified catalog select the newest version across all
  enabled trusted sources; priority, `official`, and source id break exact
  version ties. A lower-priority source publishing a newer version is therefore
  visible to updates and Store, while normal updates never move to a lower
  version.
- Losing candidates stay in `candidates` and are described in `shadowed`.
- A bare product that matches more than one provider/section coordinate sets
  `ambiguous: true` and returns no winner.
- Loaded sources are isolated: one unreachable or invalid source never fails the
  whole set, and `status()` reports per-source health.

The CLI and hub both surface the winner, every candidate, the shadowed list, and
the ignored list, so a user can see why a package resolved the way it did.

## Official and dev sources

`official` is complete and signed. It is generated by the registry site from
every published stable release and carries the full core, interfaces, adapter,
plugin, and theme sections. Prereleases are excluded from official discovery
and remain local/dev-only.

`dev` is a local source built from a checkout. It must already exist in the
shared config before a test release:

- `pnpm task release test` builds every channel for the host platform only,
  signs the tree with a local Ed25519 key, and refreshes `dist/dev-registry`;
  on Linux its desktop artifact is the raw `clara-desktop` executable from the
  same build as `pnpm task desktop install` and `reinstall`, not the AppImage,
  so test upgrades use the system WebKitGTK and keep the existing pairing;
- the configured `dev` URL is the source of truth: the tasks bake it into the
  store as the base URL, serve on its port with `pnpm task registry`, and leave
  the URL unchanged;
- if `dev` is missing or disabled, the task fails before building and tells the
  developer to add a source named `dev` in the hub panel **Store** or with
  `clara registry add dev http://<host-ip>:8799/v1 --trusted --no-check` (use
  `--no-check` before the first server is running; once it is serving, the
  normal form works);
- the key lives at `<config>/dev-signing-key.pem` (mode `0600`, never served),
  and the test task updates only the existing `dev` source's public key while
  preserving its URL, priority, trust, and enabled settings;
  `dev-store --configure-dev` likewise requires an existing `dev` source and
  only trusts its key;
- test versions are monotonic prereleases of the next patch, such as
  `0.1.6-dev.<timestamp>`, so they update over the current live release while a
  real `0.1.6` or later live release remains newer;
- the store publishes core, interfaces, adapters, and themes with only the host
  target artifacts, including signed `core/install.json`; a partial run
  preserves previously stored channels;
- the legacy `pnpm dev:registry` path can still build an unsigned partial
  adapter-and-theme tree from `dist/adapters` plus themes, with an empty core
  section;
- local artifacts are copied under `v1/artifacts` and referenced with the
  configured base URL.

The dev source is for development only. Never deploy it or point a normal user
at it. `clara update` and `clara upgrade` check the newest version across enabled
trusted sources, so a dev build such as `0.2.1-dev.<timestamp>` is newer than
official `0.2.0` while `dev` is enabled. Disabling or removing `dev` makes the
active latest official `0.2.0`; normal updates still refuse a lower version, so
`clara update` reports that the installed version is newer than the active
latest, and `clara upgrade --allow-downgrade` explains the replacement and asks
for confirmation before installing the active latest. `--registry dev` restricts
one check or upgrade to the signed dev source; explicit source selection follows
the same downgrade confirmation when the selected source's latest is lower. HTTP
source URLs are allowed for loopback and private/local IP literals (RFC1918,
Tailscale/CGNAT `100.64.0.0/10`, link-local, and IPv6 ULA/link-local), while
public HTTP and ordinary non-local HTTP hostnames require HTTPS. Remove the
source with `clara registry remove dev` when finished.

## Versions and releases

The official registry discovers and publishes only stable versions: a derived
version must contain no prerelease segment (`-`), while `+build` metadata is
allowed. Discovery filters by the derived version string rather than GitHub's
prerelease flag, so tags such as `adapters-v0.1.0-dev+fc5827f` are excluded. An
explicit tag override that names a prerelease fails instead of producing an
empty history. Prereleases remain local/dev-only and are still supported by
local and dev stores.

A package manifest lists all published stable versions for that product, newest
first, and names the newest stable version in `latest`. A published version
manifest is immutable; a new release adds a version instead of replacing the
previous one.

Published history is separate from local disk retention. After a successful
install or update, local installed copies of core, desktop, terminal, and each
adapter kind are pruned per package according to `install.keepVersions` in the
shared config (default 3; core keeps 3, desktop keeps 3, terminal keeps 3, and
each adapter kind keeps 3 separately). Pruning always keeps the active installed
version, and core additionally keeps its previous version for rollback; the
newest remaining versions fill the limit. Protected versions are kept even when
`keepVersions` is lower than their count. Only version-shaped directories are
removed, so adapter runtime data beside them is untouched. Cleanup is
best-effort after success and never fails a completed install or update.

Each channel publishes under its own tag and owns its version:

| Channel  | Tag                         | Version source                      |
| -------- | --------------------------- | ----------------------------------- |
| core     | `v<version>`                | `apps/cli/package.json`             |
| desktop  | `desktop-v<version>`        | `apps/desktop/package.json`         |
| terminal | `tui-v<version>`            | `apps/tui/package.json`             |
| adapter  | `adapter-<kind>-v<version>` | `apps/adapters/<kind>/package.json` |

Adapters release independently: a change to one adapter bumps only that kind,
while a shared adapter dependency bumps every kind at the same level. The
legacy `adapters-v<version>` bundle is folded into the history of each adapter
kind whose complete archives it contains; kinds introduced after the bundle are
skipped, while a partially uploaded kind still fails. `latest` is selected by
semantic version, not by publication time.

`core/install.json` and the one-line installer remain a projection of the newest
stable core, and `clara update` and `clara upgrade` follow that projection.
Installing an older core by coordinate is still refused. Desktop, terminal,
adapter, and theme packages resolve at any version listed in their manifest.

## Install and update flow

`clara registry install [<registry>/]<provider>/<section>/<product>[@<version>]` resolves
the coordinate through `RegistrySet` and then installs by section:

- **adapters** delegate to the adapter installer with the resolved source, so
  the adapter records its provenance for panel updates; CLI upgrades resolve
  configured sources unless `--registry <id>` selects one.
- **interfaces** installs the desktop app or terminal client; only `desktop` and
  `tui` have installers today. Installs and upgrades record optional registry provenance.
- **core** installs the resolved candidate source, so `dev` works consistently;
  the running command owns its own replacement and records optional registry
  provenance. Older core versions stay listed in the registry for inspection,
  while older local copies are pruned to the retention limit and the installer
  and updater still follow the newest stable projection.
- **themes** downloads each verified theme file, validates it with
  `@clara/theme`, and writes it under the config directory's `themes/` folder.
  The user imports it from **Settings → Appearance**.
- **plugins** resolve and report the candidate, but activation is unavailable.

`clara update` is check-only: it selects the newest version across enabled
trusted sources, reports installed core, interfaces, and adapters with their
latest published versions, and prints a drift hint when the installed version is
newer than the active latest; it never installs. `clara upgrade` installs newer
releases from that resolution (core first, then interfaces and adapters),
verifies the `core/install.json` signature and archive checksum, and keeps the
previous core for rollback; an unpackaged checkout refuses the core replacement
unless `--force` is set. `clara upgrade --allow-downgrade` opts into replacing
installed components with the active latest when that version is lower, after
explaining each replacement and confirming interactively (`--yes` is required
for non-interactive output). `--registry <id>` restricts either command to one
configured signed source, allowing HTTP for loopback and private/local sources,
and still requires downgrade confirmation when that source's latest is lower.
`clara upgrade --rollback` and
`clara upgrade --file <archive> --version <v> [--no-restart]` are exclusive
core-maintenance modes. Adapter upgrades use the resolved source by default and keep recorded provenance.

Every successful install or update prunes older local version directories for
that package using `install.keepVersions` (default 3 per package), whether the
install came from the CLI, an interface upgrade, or an adapter's runtime
self-update. Pruning keeps the active version and, for core, the previous
rollback version; adapter runtime data beside the version directories is left
untouched.

## Hub, panel, and web consumption

The hub owns a `RegistryService` over the same `config.json`. It reloads the
`RegistrySet` when the file changes, verifies every document the same way the CLI
does, and maps verified documents to Clara DTOs:

- `/v1/registry-sources` lists, adds, updates, deletes, and checks sources;
- `/v1/registry/catalog?refresh=true` returns the read-only verified package
  catalog across core, interfaces, adapters, themes, and plugins;
- `POST /v1/harness/pairings` resolves adapter manifests for pairing offers;
  `GET /v1/install?refresh=` returns install info and resolved manifests,
  `GET /v1/install/targets` lists hub SSH and Docker targets, and
  `/v1/install/jobs` starts, reads, and cancels hub-side install jobs; all
  retired `/panel/api/v1/*` routes, including the old `/panel/api/v1/install*`
  handlers, return `404`;
- `/v1/harness/adapters/:kind?registryId=` returns one adapter manifest;
- `/v1/themes` returns the verified theme catalog;
- `/v1/themes/:registryId/:provider/:product/:version/:file` returns one
  verified theme file.

The browser never contacts a registry directly. It reads adapter manifests and
theme files through the hub, which enforces the hash chain and signature rules
and keeps registry credentials off the client. The panel's **Store** calls the
hub source and catalog routes directly, manages the same `config.json` that the
CLI writes, and shows a read-only catalog of every verified package, so
`clara registry` and the panel are two views of one file.

## Dev registry workflow

```bash
pnpm task registry --build                # build and sign host artifacts, refresh and serve at the dev URL
pnpm task registry                        # serve the existing dev store at the dev URL
pnpm task release test [channels...]      # build only, without serving
clara update --registry dev               # check test components in the dev store
clara upgrade --registry dev              # install newer test components and restart
clara registry install clara/themes/aurora # themes install through the hub panel too
```

`pnpm task release test [channels...]` builds all release channels for the host
platform by default, or a subset such as `cli adapters`, into `dist/dev-registry`
without serving. After a successful store refresh, only the newest two staging
builds under `dist/test-release` are kept; older ones are removed, while failed
builds prune nothing. `pnpm task registry` serves the existing store; `pnpm task
registry --build` builds all channels first (or a selected subset) and then
serves. Both require an existing `dev` source in the shared config and fail if
it is missing or disabled, naming the hub panel **Store** or
`clara registry add dev http://<host-ip>:8799/v1 --trusted --no-check`. Use
`--no-check` before the first `pnpm task registry`, when no dev server is running
yet; once the server is up, the normal `registry add` check works. The configured
`dev` URL is the source of truth for the store base URL and serve port and is
left unchanged. The build signs the store with a local dev key, updates only the
existing source's public key while preserving priority/trust/enabled, stamps
versions like `0.1.6-dev.<timestamp>` (newer than current live, older than the
next stable live release), and writes the tree to `dist/dev-registry`. The
tasks take no `--host` or `--port`: `pnpm task registry` binds loopback for a
loopback URL and `0.0.0.0` on the URL's port for a concrete non-loopback URL so
the host and reachable devices can connect; wildcard hosts such as `0.0.0.0` and
`https://` URLs are rejected (the server is plain HTTP and no TLS proxy is
handled), and startup warns when serving beyond loopback because there is no
authentication. `pnpm task registry` reuses an existing server at the configured
address or starts one; it fails when no dev store has been built. Bare `clara update` and `clara upgrade` resolve
configured sources, so the trusted `dev` source at priority `1000` shadows
`official`; `--registry dev` restricts one command to the signed dev store. The
legacy adapter-only flow remains unsigned: `pnpm build:adapters` followed by
`pnpm dev:registry`, which accepts `--adapters <dir>`, `--themes <dir>`,
`--out <dir>`, `--host`, `--port`, and `--build-only`.

Because the shared `dev` source is added at priority `1000` and marked trusted,
a package it publishes wins over `official` while you test. Remove it with
`clara registry remove dev` when you are done. Build the signed official tree
with `pnpm build:registry`, verify it with `pnpm check:registry`, and deploy it
with `pnpm task deploy registry`, which reruns the build and check before it
uploads. The deploy task reads `CLARA_RELEASE_SIGNING_KEY` from the environment
or, when unset, from `pass clara/signing-key`, and fails before building when
the key is unavailable or empty.

## Install URLs

The stable install URLs live at the registry root and redirect to the versioned
files:

```bash
curl -fsSL https://registry.kalenmichael.com/install | sh
irm https://registry.kalenmichael.com/install.ps1 | iex
```

## Related

- [Registry CLI and panel behavior](../features/registry.md)
- [Hub API](api.md)
- [Harness adapters](../features/harness-adapters.md)
- [Theme](../features/theme.md)
