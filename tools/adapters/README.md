# Adapter release tooling

Builds the Bun-compiled harness adapter archives. Each adapter kind releases
independently under its own tag, `adapter-<kind>-v<version>`. The registry site
turns the published GitHub release assets into the canonical `v1` tree; this
tool never writes registry manifests.

## Per-kind releases

Adapters do not share a bundle or a tag any more:

| Kind       | Tag                           | Version source                        |
| ---------- | ----------------------------- | ------------------------------------- |
| `opencode` | `adapter-opencode-v<version>` | `apps/adapters/opencode/package.json` |
| `claude`   | `adapter-claude-v<version>`   | `apps/adapters/claude/package.json`   |
| `pi`       | `adapter-pi-v<version>`       | `apps/adapters/pi/package.json`       |

One GitHub release holds only that kind's archives. The legacy `adapters-v<version>`
bundle is historical: the registry can still read it, but this tooling no
longer builds or publishes it.

## CI release (the full matrix)

Run the **adapter-releases** workflow from **Actions → adapter-releases → Run
workflow** once per kind. It builds every OS on its own runner:

| Runner           | Targets                                                          |
| ---------------- | ---------------------------------------------------------------- |
| `ubuntu-22.04`   | `linux-x64`, `linux-arm64`, `linux-x64-musl`, `linux-arm64-musl` |
| `macos-15`       | `darwin-arm64`                                                   |
| `macos-15-intel` | `darwin-x64`                                                     |
| `windows-latest` | `win32-x64`, `win32-arm64`                                       |

Inputs:

- `kind` — required choice: `opencode`, `claude`, or `pi`.
- `version` — optional exact version without a leading `v`. When empty, the
  workflow uses `<apps/adapters/<kind>/package.json version>-dev+<short commit>`;
  when set it must be valid semver.
- `dry_run` — build the archives without creating a release.

The publish job uploads only the selected kind's archives to
`adapter-<kind>-v<version>` with `--latest=false`, creating or resuming a draft
release. Concurrency is scoped per kind, so two adapters can release at the same
time without blocking each other.

Archive names include the adapter kind:

```
clara-adapter-opencode-v0.1.0-linux-x64.tar.gz
clara-adapter-claude-v0.1.0-linux-x64.tar.gz
clara-adapter-pi-v0.1.0-linux-x64.tar.gz
```

It does not rebuild the registry. After the release publishes, build and deploy
the signed site locally, or dispatch `.github/workflows/registry-releases.yml`
manually:

```bash
CLARA_RELEASE_SIGNING_KEY="$(cat release-key.pem)" pnpm build:registry
pnpm check:registry
pnpm task deploy registry
```

## Dispatch releases from the latest commit

`pnpm task release adapters` dispatches the workflow for the latest commit on
`main` (or `--ref`), waits for it, verifies the release, and then moves to the
next kind:

```bash
pnpm task release adapters                              # all kinds, dev versions
pnpm task release adapters --kind opencode              # one kind
pnpm task release adapters --kind opencode --version 0.2.0
pnpm task release adapters --kinds opencode,claude       # sequential per kind
pnpm task release adapters --kinds all --no-wait        # dispatch all, no wait
pnpm task release adapters --dry-run                    # build without publishing
pnpm task release adapters --registry                   # also dispatch the registry
```

- `--kind <kind>` selects one kind; `--kinds all|opencode,claude,pi` selects a
  list (default `all`). Passing both is an error.
- `--version` is only allowed with exactly one kind. The release task passes the
  exact bumped version; without it, each kind uses
  `<apps/adapters/<kind>/package.json version>-dev+<short commit>`.
- `--no-wait` dispatches every selected kind without waiting. Otherwise each
  kind is dispatched and verified before the next starts.
- `--force` rebuilds a tag whose release already exists. Draft releases are
  resumed automatically.
- `--registry` dispatches the registry rebuild after the releases publish.

## Local build (host only)

Local builds default to the host target and write archives to `dist/adapters`;
they do not update the canonical registry.

```bash
pnpm build:adapters
pnpm build:adapters --print-targets
pnpm build:adapters --kind opencode --targets linux-x64,darwin-arm64
pnpm build:adapters --all-targets   # deliberate full local build
```

Outputs:

- `dist/adapters/<kind>/clara-adapter-<kind>-v<version>-<platform>.tar.gz`

Without `--version`, each kind uses
`<apps/adapters/<kind>/package.json version>-dev+<short commit>`.

Publish these archives to a local `dev` registry source with the registry site:

```bash
pnpm dev:registry                   # builds and serves http://127.0.0.1:8799/v1
clara registry add dev http://127.0.0.1:8799/v1 --trusted
clara adapter install opencode --registry dev
```

`dev:registry` copies the archives under its generated tree and points the
manifests at the loopback URL. Use `--build-only`, `--adapters <dir>`,
`--themes <dir>`, `--out <dir>`, `--host`, and `--port` on the registry command
to override paths. The dev source is partial and unsigned; it is never deployed.

You can also skip the archive and stage the checkout's Node build:

```bash
pnpm --filter @clara/adapter-opencode build
clara adapter install opencode --from apps/adapters/opencode
clara adapter upgrade opencode
```

## Registry contract

The registry site publishes one package per adapter under the `clara` provider:

- `v1/providers/clara/adapters/<kind>/<version>.json` lists each platform
  archive URL and SHA-256.
- `v1/providers/clara/adapters/<kind>/<version>/install.sh` detects the target,
  downloads the archive, verifies the hash, extracts it, and runs the adapter
  installer.

The OpenCode archive contains the compiled adapter and its `plugin/` assets. The
installer passes `--no-runner`; the orchestration runner is not part of a remote
adapter install. The Claude Code adapter uses the `claude` binary already
installed on the machine, and the Pi adapter uses the machine's installed `pi`
binary in RPC mode.
