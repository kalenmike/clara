# Adapter release tooling

Builds the Bun-compiled harness adapter archives. Each adapter kind releases
independently under its own tag, `adapter-<kind>-v<version>`. The registry site
turns the published GitHub release assets into the canonical `v1` tree; this
tool never writes registry manifests.

## Per-kind releases

Adapters do not share a bundle or a tag any more:

| Kind          | Tag                              | Version source                           |
| ------------- | -------------------------------- | ---------------------------------------- |
| `opencode`    | `adapter-opencode-v<version>`    | `apps/adapters/opencode/package.json`    |
| `claude`      | `adapter-claude-v<version>`      | `apps/adapters/claude/package.json`      |
| `pi`          | `adapter-pi-v<version>`          | `apps/adapters/pi/package.json`          |
| `antigravity` | `adapter-antigravity-v<version>` | `apps/adapters/antigravity/package.json` |
| `codex`       | `adapter-codex-v<version>`       | `apps/adapters/codex/package.json`       |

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

- `kind` — required choice: `opencode`, `claude`, `pi`, `antigravity`, or `codex`.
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
clara-adapter-antigravity-v0.1.0-linux-x64.tar.gz
```

The official registry build needs at least one published release of every kind, so
release a new kind before the next registry deploy.

It does not rebuild the registry. After the release publishes, build and deploy
the signed site locally, or dispatch `.github/workflows/registry-releases.yml`
manually:

```bash
CLARA_RELEASE_SIGNING_KEY="$(cat release-key.pem)" pnpm build:registry
pnpm check:registry
pnpm task deploy registry
```

## Release adapters

From a clean `main`, bump and release the adapters:

```bash
pnpm task release adapters patch                         # all five, each from its own version
pnpm task release adapters claude minor                  # one adapter
pnpm task release adapters claude --version 0.2.0
pnpm task release adapters patch --kinds claude --shared=selected
pnpm task release all patch                              # every channel in one commit
```

The task bumps `apps/adapters/<kind>/package.json`, commits, creates
`adapter-<kind>-v<version>` tags, pushes `main` and the tags, then dispatches
the per-kind workflow. `--registry` also rebuilds the registry after the
releases publish; it is opt-in.

Name one adapter before the bump to release only that adapter.
`--kind`/`--kinds` still select adapters explicitly.

If shared adapter code changed since the kind's last release and only a subset
is selected, the task warns and asks whether to release all adapters. Use
`--yes` to expand, or `--shared=selected` to keep the subset in a script. A
named adapter keeps only that adapter unless `--yes` or `--shared=all` is
passed.

Without a bump or `--version`, the command keeps the development passthrough:
it dispatches the current `<package version>-dev+<sha>` for the selected kinds,
for example `pnpm task release adapters claude`.

## Dispatch the workflow directly

`node tools/adapters/release.mjs` is the underlying dispatcher. It resolves one
version per kind from the ref, dispatches the workflow, waits, and verifies the
release before starting the next kind:

```bash
node tools/adapters/release.mjs --kind opencode              # one kind, dev version
node tools/adapters/release.mjs --kind opencode --version 0.2.0
node tools/adapters/release.mjs --kinds opencode,claude       # sequential per kind
node tools/adapters/release.mjs --kinds all --no-wait        # dispatch all, no wait
node tools/adapters/release.mjs --kind claude --version 0.2.0 --dry-run
node tools/adapters/release.mjs --kind claude --version 0.2.0 --registry
```

- `--kind <kind>` selects one kind; `--kinds all|opencode,claude,pi` selects a
  list (default `all`). Passing both is an error.
- `--version` is only allowed with exactly one kind. Without it, each kind uses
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
clara adapters install opencode --registry dev
```

`dev:registry` copies the archives under its generated tree and points the
manifests at the loopback URL. Use `--build-only`, `--adapters <dir>`,
`--themes <dir>`, `--out <dir>`, `--host`, and `--port` on the registry command
to override paths. The dev source is partial and unsigned; it is never deployed.

You can also skip the archive and stage the checkout's Node build:

```bash
pnpm --filter @clara/adapter-opencode build
clara adapters install opencode --from apps/adapters/opencode
clara adapters upgrade opencode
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
installed on the machine, the Pi adapter uses the machine's installed `pi`
binary in RPC mode, and the Antigravity adapter uses its installed `agy` binary.
