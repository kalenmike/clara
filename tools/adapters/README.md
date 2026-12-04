# Adapter release tooling

Builds the Bun-compiled harness adapters and writes their static registry files.
The hub never bundles these artifacts; it reads the registry and runs the
install script on the target.

## CI release (the full matrix)

Run the **adapter-releases** workflow from **Actions → adapter-releases → Run
workflow**. It builds each OS on its own runner:

| Runner           | Targets                                                          |
| ---------------- | ---------------------------------------------------------------- |
| `ubuntu-22.04`   | `linux-x64`, `linux-arm64`, `linux-x64-musl`, `linux-arm64-musl` |
| `macos-15`       | `darwin-arm64`                                                   |
| `macos-15-intel` | `darwin-x64`                                                     |
| `windows-latest` | `win32-x64`, `win32-arm64`                                       |

Inputs:

- `version` — optional; defaults to `<package version>-dev+<short commit>`.
- `kinds` — `all` or a comma list of `opencode`, `claude`, `pi`.
- `dry_run` — build and generate the registry without creating a release.

Linux and Windows build the other architecture with Bun's same-OS
cross-compilation; macOS runs arm64 and Intel on native runners. If a target
proves unreliable on a runner, split that target into its own native runner row
without changing the publish job.

The publish job:

1. Verifies every requested archive and hashes it.
2. Uploads the archives to the **`adapters-v<version>`** GitHub release.
3. Uploads the generated web registry as the **`adapter-registry`** workflow
   artifact. The web registry is deployed by the maintainer, not by this
   workflow.

Use `kinds: all` when the artifact will replace the whole web registry. A
partial `kinds` run contains only those harness directories; merge it with the
existing registry instead of replacing it.

The tag prefix is deliberate: the existing `hub-installers` workflow triggers
on `v*`, so `adapters-v*` keeps adapter releases separate from app releases.

Archive names include the adapter kind, so one release holds all three safely:

```
clara-adapter-opencode-v0.1.0-dev+abc1234-linux-x64.tar.gz
clara-adapter-claude-v0.1.0-dev+abc1234-linux-x64.tar.gz
clara-adapter-pi-v0.1.0-dev+abc1234-linux-x64.tar.gz
```

## Dispatch a release from the latest commit

`pnpm adapters:release` dispatches the workflow for the latest commit on
`main` (or `--ref`), waits for it, downloads the `adapter-registry` artifact,
and checks it against the exact release tag:

```bash
pnpm adapters:release                 # dispatch, wait, download, and check
pnpm adapters:release --deploy        # also regenerate and deploy the web registry
pnpm adapters:release --dry-run       # build without publishing a release
pnpm adapters:release --kinds opencode
```

The workflow uses its standard version `<package version>-dev+<short commit>`
unless `--version` is passed. `--deploy` regenerates the web registry from the
pinned tag, so a release published mid-deploy cannot split the manifest from its
archives. It refuses to deploy when another adapter release was published later;
`--allow-stale` overrides that check. `--no-wait` only dispatches, and `--force`
rebuilds an existing tag.

`latest` always means the most recently published release, not the highest
version or GitHub's release-list order. Adapter development versions carry a
commit hash that cannot order releases, and a release for an older commit can be
published later. The registry tooling sorts GitHub releases by `published_at`
(then `created_at`) before choosing one.

## Deploy the web registry

Download the `adapter-registry` artifact from the workflow run and place its
contents under `apps/web/public/adapters/`, then deploy the web app:

```bash
# after copying the artifact into apps/web/public/adapters/
pnpm deploy:web
```

`pnpm deploy:web` refuses to run when the registry is missing, partial, points
at a local archive URL, or does not match the newest adapter release. To generate the registry from the newest release
and deploy in one step, use `pnpm deploy:web:registry` instead.

The artifact path mirrors the web path:

```
apps/web/public/adapters/<harness>/manifest.json
apps/web/public/adapters/<harness>/v<version>-install.sh
```

## Generate the registry from an existing release

When the archives are already attached to a GitHub release, generate the
manifest and install script without downloading anything. The builder reads each
asset's name, size, and SHA-256 digest from the GitHub API, and points the
manifest at the asset's browser download URL:

```bash
# newest published adapters-v* release
pnpm adapters:build --from-release latest --out apps/web/public/adapters

# or pin one tag
pnpm adapters:build --from-release adapters-v0.1.0-dev+abc1234 \
  --repo kalenmike/clara \
  --out apps/web/public/adapters
```

- `--from-release latest` resolves the newest published `adapters-v*` release
  by publication time (drafts are skipped) and prints the tag it used.
- The version comes from the tag (`adapters-v0.1.0` → `0.1.0`); pass `--version`
  when the tag does not carry it.
- `--repo` defaults to `GITHUB_REPOSITORY`, then `kalenmike/clara`.
- `--api-url` defaults to `GITHUB_API_URL`, then `https://api.github.com`.
- Without `--targets`, every supported target is expected in the release. Pass
  `--targets linux-x64,darwin-arm64` to generate a partial registry.
- `--artifact-base` overrides the download URL; by default the manifest uses the
  release asset's `browser_download_url`.

The release must expose a SHA-256 `digest` for every asset. GitHub adds it to
assets uploaded after June 2025; re-upload older assets if a digest is missing.
No archive is downloaded, and no hash is computed locally.

Private repositories need `GITHUB_TOKEN` or `GH_TOKEN` for the API call.
The install script still downloads the assets without a token, so the release
itself must be publicly readable.

## Check and deploy the registry

A manifest older than the release it should mirror installs an adapter that does
not match the hub, so the deploy fails closed:

```bash
# structural check only: manifests, script hashes, HTTPS URLs, every target
pnpm adapters:check

# generate from the newest release, verify it against that release, then deploy
pnpm deploy:web:registry

# verify without deploying
pnpm deploy:web:registry --check
```

`pnpm adapters:check` resolves the newest release and compares each manifest's
version and every artifact SHA-256 with it. `pnpm deploy:web` runs the same
check before `wrangler`; set `CLARA_ADAPTER_RELEASE_TAG` to verify against a
pinned tag instead of the newest one. `pnpm deploy:web:registry` pins the
release tag before generating so a release published mid-deploy cannot split the
manifest from its archives.

`node tools/adapters/check-registry.mjs --dir <path>` checks a registry without
deploying. `--allow-local` relaxes the HTTPS requirement for a locally served
registry; never use it for the web deployment.

## Local build (host only)

Local builds are for development and for the machine you are on. They default to
the host target and write to `dist/adapters`; they do not update the canonical
web registry.

```bash
pnpm adapters:build
pnpm adapters:build --print-targets
pnpm adapters:build --kind opencode --targets linux-x64,darwin-arm64
pnpm adapters:build --all-targets   # deliberate full local build
pnpm adapters:build --kind opencode --serve   # build and serve on 127.0.0.1:8799
pnpm adapters:serve                           # serve an existing dist/adapters
```

Outputs:

- `dist/adapters/<harness>/clara-adapter-<harness>-v<version>-<platform>.tar.gz`
- `dist/adapters/<harness>/manifest.json`
- `dist/adapters/<harness>/v<version>-install.sh`

A local manifest writes relative artifact URLs, so the directory works as a
registry at any mount point:

```bash
export CLARA_ADAPTER_REGISTRY_URL=http://127.0.0.1:8799
clara adapter install opencode
```

`--serve` (or `adapters:serve`) prints that line. A served or mirrored build
writes `<base>/<kind>/<file>` URLs instead; a release keeps the flat GitHub
asset URL. You can also skip the registry and stage the checkout's Node build:

```bash
pnpm --filter @clara/adapter-opencode build
clara adapter install opencode --from apps/adapters/opencode
clara adapter upgrade opencode
```

The local manifest covers only the targets you built. Do not copy it to
`apps/web/public/adapters` unless it includes every platform you want to serve;
use the CI workflow for a complete registry.

## Registry contract

- `manifest.json` lists the version, install script, script SHA-256, and each
  platform archive URL and SHA-256.
- `v<version>-install.sh` detects the target, downloads the archive, verifies
  the archive hash, extracts it, and runs the adapter installer.
- The default release URL is
  `https://github.com/kalenmike/clara/releases/download/adapters-v<version>`.
  Override it with `--artifact-base` when the release lives elsewhere. The
  install script records the registry base (`https://clara.kalenmichael.com/adapters`
  by default, the local server with `--serve`); override it with
  `--registry-url` for another deployment.

The shell installer covers Linux and macOS. Windows users extract the archive
and run the adapter with Node. Release assets must be publicly readable for the
install script to download them.

The Claude Code adapter uses the `claude` binary already installed on the
machine; it does not embed the Agent SDK's platform binary. The installer passes
`--claude-path` when needed. The Pi adapter uses the machine's installed `pi`
binary in RPC mode.

The OpenCode archive contains the compiled adapter and its `plugin/` assets. The
installer passes `--no-runner`; the orchestration runner is not part of a remote
adapter install.
