# Adapter release tooling

Builds the Bun-compiled harness adapter archives. The registry site turns the
published GitHub release assets into the canonical `v1` tree; this tool never
writes registry manifests.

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
- `dry_run` — build the archives without creating a release.

The publish job uploads the archives to the **`adapters-v<version>`** GitHub
release. It does not rebuild the registry. After the release publishes, build
and deploy the signed site locally, or dispatch
`.github/workflows/registry-releases.yml` manually:

```bash
CLARA_RELEASE_SIGNING_KEY="$(cat release-key.pem)" pnpm build:registry
pnpm check:registry
pnpm task deploy registry
```

Archive names include the adapter kind, so one release holds all three safely:

```
clara-adapter-opencode-v0.1.0-dev+abc1234-linux-x64.tar.gz
clara-adapter-claude-v0.1.0-dev+abc1234-linux-x64.tar.gz
clara-adapter-pi-v0.1.0-dev+abc1234-linux-x64.tar.gz
```

## Dispatch a release from the latest commit

`pnpm task release adapters` dispatches the workflow for the latest commit on `main`
(or `--ref`), waits for it, and verifies the release:

```bash
pnpm task release adapters                 # dispatch, wait, and verify
pnpm task release adapters --dry-run       # build without publishing a release
pnpm task release adapters --kinds opencode
pnpm task release adapters --registry      # dispatch the registry workflow explicitly
```

The workflow uses its standard version `<package version>-dev+<short commit>`
unless `--version` is passed. `--no-wait` only dispatches, and `--force`
rebuilds an existing tag.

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

- `dist/adapters/<harness>/clara-adapter-<harness>-v<version>-<platform>.tar.gz`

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
