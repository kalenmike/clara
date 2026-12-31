# Development workflow

## Summary

All new work starts in a [rig](#task-worktrees) session worktree. The primary
checkout is the place to create worktrees, run repository-wide commands, and
land finished work; it is not the place to edit or commit.

## Task worktrees

Start with `rig session start <name>` and follow what it prints. Rig documents
its own commands and edge cases in `rig describe` and its session workflow
skill, and `rig project show` prints this repository's settings, including the
gates and merge behavior. The `session` in these commands is unrelated to a
Clara Thread.

### Thread links

`start` links the worktree to the Clara thread that ran it, so the thread's Git
panel follows the worktree even when the harness session stays in, or returns
to, the primary checkout. Claude Code, Pi, and Antigravity set
`CLARA_THREAD_ID`; OpenCode exposes its session ID as `OPENCODE_SESSION_ID`,
which rig also checks when `CLARA_THREAD_ID` is unset. Codex writes the same
link when its adapter observes a command in a linked worktree. Without a thread
ID, `start` skips the link. Use `rig session attach <name>` to link an existing
worktree, for example when a new thread continues the work. See
[harness-protocol.md](architecture/harness-protocol.md#thread-worktrees) for the
file another repository's script can write.

## Development console

`pnpm dev:console` starts a loopback-only Node server at
`http://127.0.0.1:5180`; `--port <port>` picks another port and `--no-open`
skips opening the browser. The console lives in `tools/dev-console`, has no
build step or runtime dependencies beyond Node, and is not shipped with Clara.

It shows checkout and Clara service state, installed vs local versions,
folder storage sizes, published release status, and the dev registry in
Overview, Services, Storage, Releases, and Actions tabs. The job activity bar
stays visible below every tab. **Open terminal** launches your configured
terminal (`$TERMINAL`, or the platform default) in the checkout root; the
browser does not send commands to it.
Actions run allowlisted existing `pnpm task`, `pnpm`, and installed `clara` commands;
the console does not accept free-form commands. Action groups cover the Clara stack and scoped
services, builds and install reinstalls, dev registry start/rebuild/stop,
checks, and production deploys and releases. Production and install actions
open a preview-and-confirm dialog, and releases run their existing dry run
first. Builds and checks can be cancelled; publishing and install actions
cannot.

Only one changing finite action runs at a time; long-lived servers do not hold
the lock. **Rebuild & serve** runs `pnpm task registry --build-only all` as a
tailed job in the activity bar, then starts the console-managed registry with
`pnpm task registry` when the build succeeds; a failed or cancelled build starts
no server. The console owns
only the dev registry process it starts, detects a registry started elsewhere
as external, and stops its managed registry when the console exits. It does not
adopt or kill other checkout dev servers. State refreshes live over SSE, release
status is cached and refreshed separately, and
a failed source is shown without hiding the rest. The server binds only to
loopback, checks `Host` and `Origin`, and requires a per-launch token for
authenticated API requests.

The Storage tab reports the size of the Clara config folder
(`CLARA_CONFIG_DIR` or `$XDG_CONFIG_HOME/clara`), the Clara local data folder
(`CLARA_DATA_DIR` or `$XDG_DATA_HOME/clara`), the primary repository, and each
configured git worktree individually, with file counts and share of the watched
total. The overall total stays at the top, and the rows are split into Clara
files, Repository, and Worktrees tables, each with its own subtotal. Sizes are
measured in the background without following symlinks, cached between refreshes,
refreshed on demand, and not walked on every state tick.

Run the console tests with `pnpm --filter @clara/dev-console test`.

## Incremental builds

`pnpm build` runs `turbo run build`. Each package's build task is cached against
its own tracked sources, the sources of every workspace package it depends on,
the root lockfile and config, the declared build-time environment, and the task
definition. A second run only executes tasks whose inputs changed.

Before a task runs or restores from cache, its `clean` script removes the
package's outputs. Turborepo restores cached files over the working tree without
deleting files that are no longer in the cache entry, so cleaning first keeps a
cache hit equivalent to a fresh build (no stale web chunks, bundles, or
feature-gated artifacts).

```bash
pnpm build                              # stale packages only
pnpm build:force                        # rebuild and rewrite every cache entry
pnpm build:changed                      # affected by this branch (main...HEAD)
pnpm exec turbo run build --dry=json    # task graph, hashes, inputs, outputs
pnpm exec turbo run build --filter=@clara/web
pnpm exec turbo run build --summarize   # run metadata under .turbo/runs
```

`build:changed` compares `main` with `HEAD`, so it builds nothing on `main`
itself and needs the branch history (a shallow clone falls back to every
package). It includes dependents of a changed package.

Edges the package manifests do not express are configured in `turbo.json`:
`@clara/hub-server` builds after the hub panel and hashes `infra/relay/src`,
`@clara/docs` hashes the root `docs/` tree, and `@clara/cli` uses the `transit`
task to hash the source-exported packages it bundles. `@clara/engine` also hashes the orchestration loader,
runtime, standard packages, default config, and bundled policy/sqlite sources,
because tsup inlines them and copies the assets into `dist`. The cached CLI
binary task hashes the same assets plus the engine, lab, and hub sources it
embeds.

The web and panel builds embed the checkout commit, dirty flag, and build
version. `CLARA_VERSION`, `CLARA_COMMIT`, and `CLARA_DIRTY` are part of their
cache keys when set. A surface reads the channel that ships it rather than the
repository/tooling version in the root manifest: the web client, hub panel, hub
server, engine, and lab read `apps/cli/package.json`; the desktop web bundle
reads `apps/desktop/package.json`. `pnpm cli:build` computes one identity for the
whole turbo run, so the command and the assets it embeds always agree. A direct
`build-binary.mjs --skip-assets` rejects a web or panel dist stamped by another
build instead of embedding it. Run `pnpm build:force` when the embedded identity
must match the current commit.

The local cache lives in `.turbo/cache`, is capped at 10GB by `cacheMaxSize`, and
is shared with the primary checkout when running in a task worktree. Turn off
Turbo telemetry once per machine with `pnpm exec turbo telemetry disable`.

`pnpm cli:build` builds the panel and web assets through the cache and compiles
the binary with `--skip-assets`, so an unchanged binary is not rebuilt. Release
workflows still call `build:binary` directly and always build fresh assets.
`pnpm desktop:build` caches the web desktop bundle and the installers;
`pnpm desktop:build:app` always runs Tauri but reuses the cached web stage.

Cached tasks skip post-build validators such as `check-bundle.mjs`. A failing
validator fails the task and is never cached.

## Tests

Every workspace package runs its tests with Vitest (`vitest run`). The OpenCode
plugin tests live next to the plugin source but are owned by
`@clara/adapter-opencode`, because the adapter bundles the plugin.

`@clara/relay` runs its tests in `workerd` through the Cloudflare Vitest pool.
`workerd` is a glibc binary, so the suite needs a glibc host such as Debian or
Ubuntu and does not run on musl hosts.

## Optional build features

`ENABLE_CLOUDFLARE_DEPLOYMENT` compiles the hub panel's one-click Cloudflare
relay deployment into the panel and hub service. It is a build-time switch, not a
runtime setting; changing it requires rebuilding both artifacts.

```bash
ENABLE_CLOUDFLARE_DEPLOYMENT=true pnpm build
ENABLE_CLOUDFLARE_DEPLOYMENT=true pnpm dev:server
ENABLE_CLOUDFLARE_DEPLOYMENT=true pnpm dev:panel
```

The packaged command and the checkout build use the same flag. Rebuild the hub
before starting it when the flag changes:

```bash
ENABLE_CLOUDFLARE_DEPLOYMENT=true pnpm build
```

Anything other than `1`, `true`, `yes`, or `on` builds without the feature. The
feature source is isolated under `apps/hub/server/src/features/cloudflare-deployment`
and `packages/panel/src/features/cloudflare-deployment`; the core imports only
the feature loader. The import-graph rules live in
`dependency-cruiser.config.mjs`, and `pnpm check:boundaries` runs them plus a
residual literal-path guard for dynamic imports. The hub and panel bundle checks
assert that `/v1/relay/cloudflare` routes and the Cloudflare UI are present when
the flag is enabled and absent when it is disabled.

### Desktop bundles in Docker

`pnpm task desktop docker` builds the Linux desktop bundles in Debian 12 with
Rust and the WebKitGTK toolchain, then extracts them to `dist/desktop`. It needs
Docker with Buildx; Cargo, Tauri's tool downloads, and the Rust target directory
stay in build cache mounts, so repeat builds are incremental. The wrapper stamps
`CLARA_VERSION` from the environment, `--version`, or
`apps/desktop/package.json`; the container passes it to Tauri so the web bundle,
bundled hub panel, and installers report the same version.

```bash
pnpm task desktop docker
pnpm task desktop docker --bundles deb --platform linux/amd64
```

A Linux container cannot produce macOS or Windows installers; build those on
their own hosts. AppImage bundling sets `NO_STRIP` and extract-and-run so
linuxdeploy survives without FUSE. Set `CLARA_TAURI_VERBOSE=1` to surface the
underlying bundle error, and narrow the bundle list if it still fails. See
[features/desktop.md](features/desktop.md).

### Desktop release builds

`pnpm task desktop package` builds this platform's installers the way the
release workflow does. It stamps the release version into the Tauri config and
the web bundle and writes `dist/desktop-release` with `SHA256SUMS`. Tauri cannot cross-compile the
bundles, so `.github/workflows/desktop-releases.yml` runs the script on macOS
(arm64 and x64), Linux x64, and Windows x64 and publishes a `desktop-v*` tag's
installers. Its `dry_run` dispatch input builds every platform without touching
a release. Installers are unsigned. Bump and tag with
`pnpm task release desktop <major|minor|patch>` (or `--version <v>`); the
workflow builds every platform.

### Hub CLI

The hub is a CLI service. `apps/hub/server` owns the hub code and the Bun
executable build. The build embeds the panel and compiles one executable; it
needs Bun 1.4+ but no Rust or WebView packages.

```bash
pnpm hub:binary          # panel + embedded-asset Bun executable
pnpm task hub headless   # standalone server archive and install helpers
```

`pnpm hub:binary` writes `apps/hub/server/dist/bun/clara-server` by default.
Pass `--target bun-linux-x64`, `bun-darwin-arm64`, or another Bun target for a
cross-build. `pnpm build` builds the Node server and panel, not the Bun
executable. See [features/hub-service.md](features/hub-service.md) for ports and the
runtime file.

`pnpm task hub headless` reuses the Bun build and writes a standalone archive
under `dist/headless` with the executable, an install helper, and a Linux
systemd unit, macOS LaunchAgent, or Windows sign-in task. Build each platform on
its own host. `.github/workflows/hub-installers.yml` builds macOS arm64/x64,
Linux x64, and Windows x64 when dispatched manually; it is not triggered by
release tags while the headless package is not shipped.

Each build verifies the result:

- enabled: the Cloudflare API routes, panel UI chunk, and `dist/relay/worker.mjs`
  are present;
- disabled: those routes, strings, and the relay artifact are absent.

### Packaged command

`apps/cli` builds the single `clara` executable that carries the hub, panel,
engine, and web client. It needs Bun 1.4+ and no Rust.

```bash
pnpm cli:build            # dist/package/<bun-target>/clara
pnpm task cli install      # stage the host build and link `clara` into ~/.local/bin
pnpm task cli uninstall    # remove the installed command
pnpm task cli reinstall    # build, stop, install, and start the command
```

`pnpm cli:build` writes `apps/cli/dist/package/<bun-target>/clara` for the host
target. A checkout build reports `<package version>-dev+<7-character commit>`
unless `CLARA_VERSION` is set, so `clara status` and the version store identify
the exact build. `pnpm task cli install` never builds: it installs that build
under `<data>/versions/<version>/clara`, points the user bin directory at it,
and writes `install.json` with channel `local`, so `clara doctor`, `clara
update`, `clara upgrade`, and `clara uninstall` treat it as a normal install. Use
`--from <file|dir>`, `--dry-run`, and `--bin-dir <dir>` to change the source and
target. `pnpm task cli reinstall` runs `pnpm cli:build`, `clara stop`, the
installer, and `clara start`; use `--no-stop`, `--no-start`, or `--from <dir>`
to change that sequence. See [features/hub-service.md](features/hub-service.md).

The release workflow builds every manifest target: Linux glibc and musl on x64
and arm64, macOS on x64 and arm64, and Windows on x64 and arm64. Native runners
smoke-test their own build; cross builds are compile-only.

### Terminal client

`apps/tui` builds a standalone Bun `clara-tui` executable in addition to the
Ink bundle it runs from a checkout. It needs Bun 1.4+ and no embedded assets.

```bash
pnpm tui:binary             # apps/tui/dist/package/<bun-target>/clara-tui
pnpm task tui install       # stage the host build and link `clara-tui`
pnpm task tui uninstall     # remove the linked terminal client
pnpm task tui reinstall     # build and install the terminal client
pnpm task tui smoke         # build and run the offline self-check
```

`pnpm tui:binary` writes the host target by default; pass
`--target bun-darwin-arm64` or another Bun target for a cross build. A checkout
build reports `<package version>-dev+<7-character commit>` unless
`CLARA_VERSION` is set. The local installer writes the same
`<data>/tui/versions/<version>/clara-tui` store and `tui.json` record as
`clara interfaces tui install`, so `clara interfaces tui status`,
`clara doctor`, and `clara uninstall` see it.

The registry publishes the terminal as `clara/interfaces/tui`.
`.github/workflows/tui-releases.yml` builds raw `clara-tui-<platform>` binaries
for every target on a `tui-v*` tag and runs `--self-check` on native runners.
Create the tag with `pnpm task release tui <major|minor|patch>` (or
`--version <v>`) before rebuilding the full registry.

### Preview client packages

External TUI testers install the client SDK chain from tarballs or a local
registry until the packages are published to npm. The source manifests stay
`private: true`; both paths stage a publishable copy.

```bash
pnpm packages:pack
```

This builds `@clara/api-contract`, `@clara/shared-types`, `@clara/crypto`,
`@clara/api-client`, and `@clara/sdk`, then writes npm tarballs plus
`dist/packages/install.md` to `dist/packages`. Install all five together in a
fresh project because their manifests reference each other by version:

```bash
npm install ./clara-api-contract-0.1.0.tgz ./clara-shared-types-0.1.0.tgz \
  ./clara-crypto-0.1.0.tgz ./clara-api-client-0.1.0.tgz ./clara-sdk-0.1.0.tgz zod
```

For a registry-based loop, run Verdaccio and publish a preview version in
separate terminals:

```bash
pnpm packages:registry        # 127.0.0.1:4873, storage in .verdaccio/
pnpm packages:publish:local   # adds -preview.<timestamp> and publishes tag preview
```

Then install the shared preview tag:

```bash
npm install @clara/sdk@preview zod --registry http://127.0.0.1:4873
```

The preview registry requires a publisher login. Run
`npm adduser --registry http://127.0.0.1:4873` once; credentials stay in your npm
config, never in the repository. Reset the registry with `rm -rf .verdaccio`.

`yalc` is convenient for a single-package edit loop, but it does not model this
five-package dependency chain well. Use the tarball set or the local registry so
sibling versions resolve together.

### Registry site

`apps/registry` (`@clara/registry-site`) is the static Cloudflare Pages site that
generates the signed registry tree. `packages/registry` (`@clara/registry`) is the
shared foundation: config, wire schemas, hash chain, verified source client, and
resolver used by the CLI, hub, panel, and the site.

```bash
pnpm build:registry         # build the official tree from every published stable release (needs CLARA_RELEASE_SIGNING_KEY)
pnpm check:registry         # verify dist: hash chain, signatures, installer projection, headers
pnpm dev:registry           # build and serve a local dev source on 127.0.0.1:8799
pnpm task deploy registry   # build:registry, check:registry, then deploy dist
```

`build:registry` discovers every published stable command, desktop, terminal,
and per-kind adapter release, writes `dist/`, and signs the master and core indexes
plus the installer projection with Ed25519. The installer projection, `clara update`,
and `clara upgrade` still follow the newest stable core. A full registry requires at
least one release in every channel, including all three adapters, so publish a
`tui-v*` release before rebuilding it. A checkout can build a deterministic
fixture with no network or signing key:

```bash
pnpm --filter @clara/registry-site build          # fixture, ephemeral key; never deploy
pnpm --filter @clara/registry-site build:release  # every published stable GitHub release
pnpm --filter @clara/registry-site check          # validate dist
pnpm --filter @clara/registry-site test
```

The root install URLs redirect to the versioned files:

```text
https://registry.kalenmichael.com/install     -> /v1/install
https://registry.kalenmichael.com/install.ps1 -> /v1/install.ps1
```

`pnpm task deploy registry` resolves `CLARA_RELEASE_SIGNING_KEY` from the
environment and otherwise reads `pass clara/signing-key`; it fails before
building when pass is unavailable, fails, or returns an empty value. The key is
passed to the build and check steps, not the wrangler deploy.

`check:registry` verifies the full hash chain, both index signatures, the
installer projection, installer substitutions, artifact metadata, required
sections, and cache headers. `pnpm task deploy registry` reruns the build and
this check before it deploys. Release workflows
publish artifacts only; build and deploy the registry locally, or dispatch
`.github/workflows/registry-releases.yml` manually.

### Dev registry source

The local `dev` source is a signed store under `dist/dev-registry`.
`pnpm task release test` builds every release channel for the host platform
only (or selected channels), signs the tree with a local Ed25519 key, refreshes
the store, and updates the existing shared `dev` source's signing public key.
After the store refresh succeeds it keeps only the two newest staging builds in
`dist/test-release` (the new build and the previous one) and removes older
ones; failed builds leave the staging directories untouched. `pnpm task registry`
serves the existing store at the configured dev URL, and
`pnpm task registry --build` refreshes it from an all-channel test release first:

```bash
clara registry add dev http://<host-ip>:8799/v1 --priority 1000 --trusted --no-check # first time only
pnpm task release test                         # all channels, host platform only
pnpm task release test cli adapters            # selected channels
pnpm task registry                             # serve the existing store at the configured dev URL
pnpm task registry --build                     # build all channels, then serve
pnpm task registry --build cli adapters        # build selected channels, then serve
pnpm task registry --build-only                # build all channels, then exit
pnpm task registry --build-only cli adapters   # build selected channels, then exit
clara update --registry dev                    # check the local test components
clara upgrade --registry dev --force           # install them from a checkout and restart
```

On Linux the dev store publishes the desktop app as the raw `clara-desktop`
executable from the same build that `pnpm task desktop install` and `reinstall`
use, not the AppImage. Test upgrades therefore use the system WebKitGTK and
keep the existing pairing database readable.

The shared registry config (`~/.config/clara/config.json` or
`$CLARA_CONFIG_DIR/config.json`) must already contain a source named `dev`. The
configured `dev` URL is the source of truth: the tasks bake it into the store
as its base URL, use its port when serving, and leave the source URL unchanged.
If `dev` is missing or disabled, the task fails before building and points to
the hub panel **Store** or to adding it with
`clara registry add dev http://<host-ip>:8799/v1 --trusted --no-check`; use
`--no-check` before the first `pnpm task registry` because the dev server is
not running yet, and omit it once a server is running. The tasks do not accept
`--host` or `--port`.

`pnpm task registry` binds loopback for a loopback dev URL (`http://127.0.0.1:<port>/v1`,
`localhost`, `::1`). A concrete non-loopback URL, such as a LAN
`http://192.168.1.20:8799/v1`, Tailscale `http://100.x.y.z:8799/v1`, or a
WireGuard private IP, binds `0.0.0.0` on that port so the host can use its own
IP and other devices on reachable networks can connect. Wildcard hosts such as
`0.0.0.0` and `https://` dev URLs are rejected: the task serves plain HTTP and
does not handle a TLS proxy. Startup warns when serving beyond loopback because
the server has no authentication and exposes dev binaries to attached networks.

The signing key lives at `<config>/dev-signing-key.pem` with mode `0600`, outside
the served tree, and is reused across test builds. Existing `dev` source
priority, trust, and enabled settings are preserved; the task updates only its
public key. Each test build gets a prerelease version
derived from the channel manifest and the newest stable live release, such as
`0.1.6-dev.1797690600123`: it is newer than the current live version and older
than the next stable `0.1.6`, so a real release remains clearly newer. The
version is stamped into the built artifacts and local manifests. The store keeps
the latest test build per channel and preserves unselected channels;
`pnpm task registry` reuses a server already serving the store at the configured
address, or starts one. `pnpm task registry --build` refreshes the store before
serving all channels or the selected channels; `--build-only` refreshes the
store and exits without serving. Bare `clara update` and `clara upgrade` resolve
configured sources, so a trusted `dev` source at priority `1000` shadows
`official`; `--registry <id>` restricts one command to a configured signed
source. Registry HTTP URLs are allowed for loopback and private/local IP
literals (RFC1918, Tailscale/CGNAT `100.64.0.0/10`, link-local, and IPv6
ULA/link-local), while public HTTP and ordinary non-local HTTP hostnames require
HTTPS.

The legacy adapter-only flow remains unsigned, builds a partial tree from
`dist/adapters` plus themes, and is useful for adapter iterations:

```bash
pnpm build:adapters                       # write dist/adapters/<kind>/*.tar.gz
pnpm dev:registry                         # build and serve http://127.0.0.1:8799/v1
clara registry add dev http://127.0.0.1:8799/v1 --priority 1000 --trusted
clara registry list
clara registry install clara/adapters/opencode # or the themes
clara registry remove dev                 # when finished
```

Use `--adapters <dir>`, `--themes <dir>`, `--out <dir>`, `--host`, `--port`, and
`--build-only` to override the registry command's inputs for that flow. Because
`dev` is added at priority `1000` and is trusted, its packages win over
`official` while you test. Never deploy the dev tree. See
[architecture/registry.md](architecture/registry.md) and
[features/registry.md](features/registry.md).

### Onboarding sandbox

`pnpm task sandbox` runs a disposable Debian 13 machine in Docker for testing
onboarding on a computer that has never seen Clara. You drive the real installer
from its shell, and Clara Desktop and Firefox open as windows on your display.

```bash
pnpm task release test             # build what you want to test
pnpm task sandbox start            # clean machine and shell, dev registry
pnpm task sandbox start --official # the published release instead
pnpm task sandbox start --fresh    # replace the existing machine
pnpm task sandbox shell            # another shell; starts a stopped machine
pnpm task sandbox remove           # delete the machine and its X cookie
```

`start` prints the install command to paste. After it finishes, open a new shell
so `~/.local/bin` is on `PATH`, then run `clara setup` and `clara-desktop`.
Leaving a shell keeps the machine running.

- **Dev registry.** The default never builds: it installs the last
  `pnpm task release test` from this checkout, or from the primary checkout when
  a worktree has none. For a loopback `dev` URL the sandbox serves the mounted
  store itself, so `pnpm task registry` is not needed and a later test release
  is visible to `clara update` inside it. For any other URL, keep
  `pnpm task registry` running. The sandbox starts with the `dev`
  source in its `config.json`, because the desktop app and adapters resolve
  through that file and would otherwise come from `official`.
- **Login service.** systemd is PID 1 and the `dev` user has a user manager, so
  `clara setup` installs its real systemd unit and `docker restart clara-sandbox`
  behaves like a reboot.
- **Isolation.** The container is unprivileged and publishes no ports, so its hub
  cannot collide with yours. It does get a trusted cookie for your X display:
  programs in it can see and control your other windows. Run only Clara builds.

It needs Linux, Docker 28 or newer, `xauth`, and a local X display (Wayland works
through XWayland). The image sets `LIBGL_ALWAYS_SOFTWARE=1`: without it, Mesa
tries the host's GPU driver and, with proprietary NVIDIA drivers, Clara Desktop
opens a window that never paints. GPU rendering problems therefore cannot appear
here. Two other onboarding failures cannot appear either: containers have no
FUSE, so the image sets
`APPIMAGE_EXTRACT_AND_RUN=1` for the official AppImage, and WebKitGTK is
preinstalled for the raw `clara-desktop` binary in test releases.

### Panel UI and adapter installs

`packages/panel` (`@clara/panel`) owns the shared panel UI. The optional panel
service process serves public assets and proxies the panel API on loopback to
hub-server's token-authenticated private backend, while hub-server owns state
and control; the web and desktop clients render the same package at `/hub` over
the paired E2EE connection and show an explicit unavailable state when the panel
service is off or unreachable. Hosts differ only in the API
transport and capability set: the served panel keeps its HttpOnly panel login
cookie, while a tunneled panel uses a panel login bearer token and disables controls
that would cut its own connection.

`packages/ui` (`@clara/ui`) owns the component library shared by every surface:
the shadcn primitives, `cn`, and the Clara patterns for status badges, notices,
empty states, key/value rows, copy actions, and section cards. Import from the
explicit component, pattern, or lib subpath; do not copy a primitive into a
surface package. See [ui.md](ui.md).

`packages/theme` (`@clara/theme`) owns the palettes and type tokens shared by the
web client, the hub panel, and the lab. Tailwind hosts import `theme.css`; the
standalone lab imports the Tailwind theme and utilities layers plus `theme.css`
without preflight.

`packages/adapters/install` owns install planning, target discovery, and jobs for
hub-server's panel install API: local installs run on the hub machine, Docker
installs use Docker there, and SSH installs use the hub machine's SSH config and
agent. `apps/desktop` is only the Tauri shell and the web desktop bundle; it runs
no install tooling of its own.

## Developer commands

Clara has four command surfaces:

- The packaged `clara` command owns hub-server lifecycle, optional services,
  devices, adapters, runners, registry, setup and the login service, interfaces,
  and updates. Run it from source with `pnpm cli`, or install a build with
  `pnpm task cli install`. This is a breaking command surface: the old top-level
  `ps`, `logs`, `install`, `adapter`, `runner`, `routing`, `desktop`, `tui`, and
  `service` commands are removed.
- `pnpm task ...` owns developer workflow commands: local checkout maintenance,
  dev registry serving and test releases, artifacts, deploy, and release.
- `pnpm dev`, `pnpm dev:*`, and `pnpm docs` run source development servers.
- Single-purpose build, check, and test scripts stay as direct `pnpm` scripts;
  `pnpm task scripts` lists them by role.

`clara-dev`, `pnpm clara`, and `pnpm clara:link` no longer exist.

### Task workflows

`pnpm task` with no arguments prints the workflow index grouped into
**Develop** commands that stay local to the checkout and dev store, **Production**
commands (`deploy` and `release`) that affect production, and **Reference**.
The direct `pnpm` scripts live behind the separate `scripts` reference command,
so the dashboard stays short.

```bash
pnpm task registry [channels...] [-b|--build] [--build-only]
pnpm task deploy web|relay|registry
pnpm task release status
pnpm task release test [channels...]
pnpm task release adapters [<adapter>] [major|minor|patch]
pnpm task release desktop|tui|cli <major|minor|patch>
pnpm task release all <major|minor|patch>
pnpm task release registry
pnpm task desktop docker|package|reinstall|install|uninstall|icons
pnpm task cli reinstall|install|uninstall|smoke
pnpm task hub headless
pnpm task icons
pnpm task sandbox start|shell|remove
```

`pnpm task deploy web` stamps the current `apps/cli` version into the bundle, so
the deployed `/healthz`, UI, and bundled hub panel match the command channel
rather than the checkout's `-dev` identity.

`release status` compares every published artifact with `origin/main` and shows
which channels have shipped changes, which have no release, and whether the
official registry lists the newest versions. It uses the GitHub Releases API
(set `GITHUB_TOKEN` or `GH_TOKEN` for a private repository, or authenticate
`gh`), scopes changes to the workspace inputs each artifact actually bundles,
and ignores docs and tests. Pass `--offline` to use local tags, `--json` for a
machine-readable report, and `--check` to exit non-zero when a release or
registry deploy is pending.

`release all` bumps every channel in one commit, `release registry` re-dispatches
the registry workflow without a release, and adding `--registry` to a release
rebuilds the registry after it publishes. `release cli` and `release all` build
and smoke the packaged command on this machine before they commit or tag, so a
binary that cannot start never gets a tag; they need Bun, and `--skip-smoke`
bypasses the check.

Every deploy target builds first: `web` runs `pnpm build --filter @clara/web` so
only the web client and its dependency graph are rebuilt, `relay` bundles the
Worker, and `registry` rebuilds and verifies the signed tree. Add `--dry-run` to
print the steps without running them.

`pnpm task scripts` prints every direct script grouped by role (Develop, Build,
Packages, Verify, Sites, and Git hooks). Pass a group name or prefix to narrow
the list:

```bash
pnpm task scripts          # every direct script
pnpm task scripts verify   # only the Verify group
pnpm task scripts git      # only the Git hooks group
```

`deploy` publishes the web client, relay, or signed registry. `release`
dispatches adapter releases and tags command or desktop releases; the releases
publish artifacts only, so build and deploy the registry separately. `desktop
package` builds this platform's installers while `desktop docker` builds the
Linux bundles in Docker. `cli reinstall` builds, stops the stack, installs the
new command, and starts it.
Use `--help` on any group or command for options and the reminders shown after a
successful run.

### Security scan

`pnpm check:security` runs the checkout's OpenGrep rules over the repository and
exits non-zero on a finding. The rules live in `tools/security/opengrep/rules`
and cover committed secrets, browser HTML and code-evaluation sinks, credential
storage, child-process and SQL interpolation, constant-time secret comparison,
TLS verification, cryptography, and the relay's E2EE boundary.

OpenGrep is an external binary, not a workspace dependency. Install OpenGrep 2.x
before running the check. The scan is intentionally outside `pnpm check`, so a
checkout without OpenGrep can still run the normal verification suite.

```bash
pnpm check:security        # scan the checkout
pnpm check:security:rules  # validate the rule files
```

Suppress a reviewed false positive with `// nosemgrep: <rule-id>` on the line
above, and explain why. See `tools/security/opengrep/README.md` for the rule
catalog and the initial baseline finding.

### Unused code and exports

`pnpm knip` is part of `pnpm check` and fails on unused files, dependencies,
exports, and exported types. Only symbols reachable from a declared entry are
public: a package's `exports` and `bin` targets, `src/index.ts` when `exports`
points at it, `index.html`, and the entry files a package script runs.

- A helper used only inside its module should not be exported.
- A symbol with no importers and no internal use is dead code; delete it.
- A test-only helper belongs in the test or a test module, not in a production
  export.
- A file loaded by path needs a direct import or a narrow, explicit `entry`
  pattern. Never mark a whole source tree (`src/**/*.ts`) as an entry, and do
  not add `ignoreIssues` or `ignoreExportsUsedInFile` for hand-written code.

When a workspace uses a compiled extension such as CSS or MDX, include it in
that workspace's `project` patterns so knip follows its imports; see
`knip.json`.

### File size

`pnpm lint` warns when a file passes 300 counted lines and fails when one
passes 1,000. Blank lines and comments are not counted, and `*.generated.ts`
files are exempt.

The files that were already over 1,000 lines when the limit was added are
listed in `tools/cli/src/lib/oversized-files.json` with the size each had then.
A listed file fails lint once it grows more than 25 lines past that size. The
margin absorbs small edits from branches that merge without seeing each other;
it is not room to grow into.

- When you split a listed file, lower its number, or remove the entry once the
  file is under 1,000 lines.
- Do not add an entry or raise a number. Split the file instead.

### Source development

```bash
pnpm dev                 # web on :5173 and the hub service on :8788
pnpm dev:web             # web only
pnpm dev:server          # hub service only
pnpm dev:panel           # hub panel only
pnpm dev:lab             # Clara Lab (Vite :5175, lab server :8791)
pnpm dev:relay           # local wrangler dev for the Worker/DO
pnpm docs                # documentation site on :5176
pnpm docs:check          # guide and internal index/link check
pnpm docs:typecheck      # typecheck the documentation site
```

The web dev server names its checkout in the tab title and in a floating button
on every screen; the primary checkout is highlighted. Open the
button for the folder path, branch, commit, and uncommitted file count, or to
hide it. Drag it to move it; it snaps to the nearest corner or to the
top or bottom middle. It describes the web code only: the hub on :8788 can be running
from another checkout. The panel lives in `apps/web/src/components/dev-tools`,
and the bundle check fails if it reaches a build.

### Packaged command

```bash
# Lifecycle
clara start|stop|restart|status [--json]
clara log
clara services status [--json]
clara services <engine|lab|panel|web> start|stop|restart|status|log
clara services panel|lab|web --open
clara services engine routing show|set|clear
clara clients status [--json]
clara clients pair [--no-relay] [--no-qr] [--cancel <pairing-id>] [--json]
clara devices status [--json]
clara devices list [--json]
clara devices alias <id> [<name> | --clear] [--json]
clara devices revoke <id> [--json]
clara devices revoke --all [--json]
clara devices purge <id> [--json]
clara setup

# Hub device runner
clara runners start [--workspace <path>] [--foreground]
clara runners stop [--workspace <path>]
clara runners restart [--workspace <path>]
clara runners status [--workspace <path>] [--json]
clara runners log [--tail <n>] [--no-follow]

# Adapters
clara adapters search [--json]
clara adapters list [--json]
clara adapters install <kind>[@version] [--pair <code>] [--from <path>] [--reuse-pairing]
clara adapters <kind> upgrade [--registry <id>] [--no-start] [--json]
clara adapters upgrade [kind...] [--registry <id>] [--no-start] [--json]  # compatibility form
clara adapters verify <kind> [--directory <path>] [--write] [--json]
clara adapters start|stop|restart|status
clara adapters start|stop|status|log|verify <kind>
clara adapters remove <kind> [--purge]
clara adapters pair <kind> [--harness <kind>] [--transport local|relay|docker] [--ws-url <url>] [--install] [--json]
clara adapters pair --cancel <pairing-id> [--json]

# Setup and maintenance
clara interfaces desktop|tui install|upgrade|status|uninstall
clara interfaces tui [args]
clara update [--registry <id>] [--json]              # check-only; --check is an alias
clara upgrade [--registry <id>] [--json] [--no-restart] [--force]
clara upgrade --rollback | --file <archive> --version <v> [--no-restart]
clara doctor
```

The packaged command supervises hub-server and the desired resources and owns
optional services, devices, adapters, runners, registry, interfaces, setup, and
updates. Optional services (engine, Lab, panel, web) are off by default on a
fresh install; desired choices for services, adapters, and the hub runner persist
in `composition.json` under the config directory. Scoped `services` start enables
and scoped stop disables so the choice stays off at boot; top-level stop stops
every local resource without changing intent, and top-level start/restart starts
hub-server plus the desired resources. Global operations report unreachable
remote resources gracefully and retain intent. The panel is its own optional
process with a private hub-server backend on port `8792`
(`CLARA_PANEL_BACKEND_PORT`) and public assets/API proxy on port `8790`; it has
no checkout-only rebuild, MCP-bridge, or Lab-check operations.

### Checkout maintenance

```bash
pnpm task checkout rebuild [status|build|adapters|restart|health|inspect|recover]
pnpm task checkout rebuild --help
pnpm task checkout mcp install|uninstall|status|config [--api] [--no-start]
pnpm task checkout lab check [--workspace <path>] [--target <ref>] [--config <path>] [--json]
pnpm check:boundaries
```

`rebuild` snapshots the running services, installs dependencies, builds the
checkout, reinstalls the configured adapters and MCP entry, restarts only the
captured services, and verifies their health. It accepts `--json`, `--root`,
`--state`, `--dry-run`, `--manage-external`, `--force`, `--skip <service>`,
`--lines`, and `--mcp/--no-mcp`. The standard `std:maintenance/rebuild` pipeline
drives the same commands one step at a time; see
[features/orchestration/maintenance.md](features/orchestration/maintenance.md).

`mcp` installs the checkout's OpenCode MCP bridge. `lab check` compiles a
package target and exits non-zero on errors; it requires a built Lab (`pnpm
build`). Use `pnpm dev:lab` for the standalone workbench.

Install the read-only API MCP for live frontend testing:

```bash
pnpm task checkout mcp install --api
```

The bridge reads `CLARA_API_URL` (default `http://127.0.0.1:8788`) and
`CLARA_API_TOKEN_FILE` (default `<hub config dir>/api.token`). See
[architecture/api.md](architecture/api.md).

### Adapter development from this checkout

```bash
pnpm build:adapters --kind opencode           # write dist/adapters/opencode archives
pnpm dev:registry                             # serve the dev source on 127.0.0.1:8799
clara registry add dev http://127.0.0.1:8799/v1 --priority 1000 --trusted
pnpm cli registry install clara/adapters/opencode # or: --from apps/adapters/opencode
pnpm --filter @clara/adapter-opencode build   # rebuild before --from
pnpm task checkout mcp install [--api]        # checkout-only MCP bridge
```

`clara adapters list` shows every installed adapter and its runtime state.
`clara adapters status <kind>` prints the hub link and harness health;
`clara adapters verify <kind>` runs the native-store checks, with `--directory`
and `--write` for a scratch harness session. `clara adapters pair <kind>` issues
an adapter pairing offer through the hub API, and `clara adapters install <kind>`
issues a fresh code from the hub API when `--pair` is omitted; an explicit
`--pair <code>` stays hub-independent. Pass `--from <package|dist>`
to install a build from a checkout instead of a registry release; an existing
pairing is reused unless `--pair` is also given. `clara adapters <kind> upgrade`
(or the compatibility form `clara adapters upgrade <kind>`) reruns the whole
install with the saved pairing and replays the original install flags, keeping
the same version when none is newer, so a rebuild refreshes the binding, service,
and runner without a new code; top-level `clara upgrade` upgrades only newer
releases.
`--mcp` registers the OpenCode MCP bridge during install; the bridge is a stdio
process, not a service.

For adapter development, publish a local `dev` registry source:

```bash
pnpm build:adapters --kind opencode
pnpm dev:registry
clara registry add dev http://127.0.0.1:8799/v1 --priority 1000 --trusted
pnpm cli registry install clara/adapters/opencode
```

The local source is partial and unsigned; see
[architecture/registry.md](architecture/registry.md). Remove it with
`clara registry remove dev` when finished.

Or install the checkout's Node build directly:

```bash
pnpm --filter @clara/adapter-opencode build
pnpm cli adapters install opencode --from apps/adapters/opencode
pnpm cli adapters opencode upgrade   # reruns install without a new pairing
```

`pnpm dev:lab` runs the standalone Lab workbench. The one-shot checks are
`pnpm task checkout lab check`, `pnpm docs:check`, and `pnpm docs:typecheck`.
The adapter daemon publishes a consumer to the machine's device runner, and
`clara-adapter-<kind> runner start|stop|status` edits its control file from a
checkout build. On the hub host, `clara runners start|stop|restart|status|log` manages
the hub consumer and the machine-wide child; `start` requires a reachable engine
and uses the live supervisor or a detached `clara __runner-manager`.

Use these commands instead of calling the workspace scripts directly so that
agents and developers share one command surface.

## Hub API

The hub serves its API on the local listener (default `http://127.0.0.1:8788`).
Swagger UI is at `/docs` and the OpenAPI document is at `/openapi.json`. The
loopback API requires the bearer token in the hub config directory
(`api.token`); the WebSocket transport authenticates with the paired device.

Response DTOs and OpenAPI components live in `packages/contracts/api-contract` as zod
schemas. The hub registers them directly with `hono-openapi`; there is no
generation step. `@opencode/client` stays inside `apps/hub/server` and `tools/lab`,
and `pnpm check:boundaries` enforces that split.

Install the read-only API MCP for live frontend testing:

```bash
pnpm task checkout mcp install --api
```

The bridge reads `CLARA_API_URL` (default `http://127.0.0.1:8788`) and
`CLARA_API_TOKEN_FILE` (default `<hub config dir>/api.token`). See
[architecture/api.md](architecture/api.md).

## Local state

The packaged command and checkout maintenance tools both use the host
directories under `~/.config/clara` and `~/.local/share/clara`.

| State           | Location                              |
| --------------- | ------------------------------------- |
| Server config   | `~/.config/clara`                     |
| Registry config | `~/.config/clara/config.json`         |
| Server database | `~/.local/share/clara/clara.db`       |
| Engine database | `~/.local/share/clara/engine.db`      |
| Engine token    | `~/.local/share/clara/engine.token`   |
| Device runner   | `~/.local/share/clara/runner-managed` |
| Rebuild state   | `~/.local/share/clara/rebuild`        |
| Workspace       | the checked-out path                  |

Installed package versions live under `~/.local/share/clara`: core in
`versions/`, desktop in `desktop/versions/`, terminal in `tui/versions/`, and
each adapter kind in `adapters/<kind>/<version>/` beside its runtime files. The
shared config accepts optional `"install": { "keepVersions": <n> }` (positive
integer, default 3 when absent or unreadable) to bound local retention per
package after successful installs and updates. Pruning keeps the active version
and core's previous rollback version, removes only version-shaped directories,
leaves non-version adapter runtime files alone, and is best-effort; there is no
CLI command for the setting yet.

The device runner directory holds one set of machine-wide files:
`machine.lock`, `workspaces.json`, `runner.pid`, `runner.log`, and
`disabled.json`, plus the hub control `hub.json`, its detached manager pid
`hub-manager.pid`, and one heartbeat file per consumer under
`consumers/<id>.json`. Each adapter keeps its own `runner-control.json` under
`<data>/clara/adapters/<kind>/`. The old machine `state.json` and
per-workspace `runner-*.pid` files are read or stopped once, then ignored.

Back up a local install by archiving the two host directories while the stack
is stopped. Hub setup, setup tokens, and admin resets use the hub binary
directly: `node apps/hub/server/dist/index.js setup --password-stdin`, or the
installed `clara-server` binary.

## Pipeline development

Pipeline authors work on the package files directly, then use Clara Lab to see
what the compiler resolves:

```bash
clara services lab start                     # preview + probe in a browser
pnpm dev:lab                                 # Vite on :5175, lab server on :8791
pnpm task checkout lab check --target std:software/feature
pnpm task checkout lab check --json          # CI-friendly diagnostics
```

`check` exits non-zero on compile errors. It ignores warnings, so it can run in
a pre-commit hook or CI without blocking on author feedback. The lab compiles
the files on the host; when the engine runs in a container, enter the host
path under **Files on this machine** and the container mount under **Workspace
inside the engine** in Setup, then run **Check setup**. See
[features/orchestration/lab.md](features/orchestration/lab.md).
