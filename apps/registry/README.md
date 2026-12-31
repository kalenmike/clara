# `@clara/registry-site`

Static Cloudflare Pages deployment for the Clara registry. It generates the
canonical `v1` tree from published GitHub releases and is the `official` source
for the CLI, hub, and web client.

- Registry sources: `official` (hosted) and `dev` (local).
- Provider: `clara` (display name Clara). Core is provider-less.
- Registry host: `registry.kalenmichael.com`.
- Canonical source base: `https://registry.kalenmichael.com/v1`.

## Build

```bash
pnpm --filter @clara/registry-site build          # deterministic fixture, no network
pnpm build:registry                               # every published GitHub release
pnpm check:registry                               # validate dist
pnpm --filter @clara/registry-site test
pnpm task deploy registry                         # wrangler pages deploy dist
```

`build` uses `src/fixtures.ts` so a checkout can build without GitHub or a
signing key. It still produces a fully signed tree with an ephemeral Ed25519
key. Never deploy that output.

`build:release` discovers every published command, desktop, terminal, and
per-kind adapter release. Legacy `adapters-v*` bundles are merged into each
adapter kind, every version is published, and `latest` points at the newest
stable semver:

```bash
CLARA_RELEASE_SIGNING_KEY="$(cat release-key.pem)" \
  pnpm --filter @clara/registry-site build:release
```

For backfills or tests, each channel accepts an optional single-tag override;
the other channels still discover their full history:

```bash
CLARA_RELEASE_SIGNING_KEY="$(cat release-key.pem)" \
  pnpm --filter @clara/registry-site build:release \
  --cli-tag v0.2.0 \
  --desktop-tag desktop-v0.2.0 \
  --tui-tag tui-v0.2.0 \
  --adapter-tag adapters-v0.1.0
```

`--adapter-tag` pins one legacy bundle and applies it to every adapter kind.
Without overrides the CLI discovers `adapter-<kind>-v*` releases plus any legacy
`adapters-v*` bundles. A full registry requires at least one terminal release,
so publish `tui-v*` before rebuilding it.

The generator reads asset names, sizes, and GitHub SHA-256 digests without
downloading archives. A required asset without a digest fails the build. Set
`GITHUB_TOKEN` for rate limits and private repositories.

`build` writes `dist/`; `check` validates `dist/`; `deploy` runs:

```bash
wrangler pages deploy dist --project-name clara-registry
```

`pnpm task deploy registry` reads `CLARA_RELEASE_SIGNING_KEY` from the
environment when set and otherwise from `pass clara/signing-key`, failing
before building if the key is unavailable or empty.

## Generated tree

```text
dist/
  index.html                              static package index with every version, no JavaScript
  _headers
  _redirects
  v1/
    index.json                            signed master index
    index.json.sig
    public-key.txt
    install                               shell installer (signed projection)
    install.ps1
    core/
      index.json                          signed core section index
      index.json.sig
      install.json                         signed installer projection
      install.json.sig
      clara/index.json
      clara/<version>.json
    interfaces/index.json
    adapters/index.json
    plugins/index.json
    themes/index.json
    providers/clara/index.json
    providers/clara/interfaces/index.json
    providers/clara/interfaces/desktop/index.json
    providers/clara/interfaces/desktop/<version>.json
    providers/clara/adapters/<product>/index.json
    providers/clara/adapters/<product>/<version>.json
    providers/clara/adapters/<product>/<version>/install.sh
    providers/clara/themes/<product>/index.json
    providers/clara/themes/<product>/<version>.json
    providers/clara/themes/<product>/<version>/themes/<file>.json
```

Core is provider-less. Every other section uses provider `clara`. Every parent
reference is `{ url, sha256 }` over the exact child bytes. Master and core
indexes carry detached Ed25519 signatures; the installer projection has its own
signature because installers read it directly.

Release archives stay on GitHub and use absolute `browser_download_url` values.
Theme files, plugin files, and install scripts are stored in the registry and
referenced relative to their version manifest. Local builds copy archives under
`v1/artifacts` so the source is self-contained.

## Installer projection

`v1/core/install.json` is an installer convenience, not a separate source of
truth. It contains the latest core version and its platform artifacts so the
shell installer does not need to follow master → core → version. `check`
compares it field-for-field with `core/clara/<version>.json`, and verifies its
signature with the same key as the master index.

`v1/install` and `v1/install.ps1` are rendered from `templates/` with the
canonical base URL and public key baked in. The version manifest still owns the
authoritative `install` reference and artifact hashes. The site exposes the
stable one-line URLs at the registry root:

```bash
curl -fsSL https://registry.kalenmichael.com/install | sh
irm https://registry.kalenmichael.com/install.ps1 | iex
```

`_redirects` sends those root URLs to the versioned files.

## Themes

Registry themes are additional to the bundled Clara palette in `@clara/theme`.
Author them under `themes/clara/<id>.json`; see
[`themes/README.md`](themes/README.md). Each file is validated with
`@clara/theme`, hashed, and published as an immutable versioned theme file.

## Local `dev` source

Test releases build and sign host-platform artifacts in the local store under
`dist/dev-registry`. The shared CLI config must already contain a source named
`dev`; its URL is the source of truth for the store base URL and serve port:

```bash
clara registry add dev http://<host-ip>:8799/v1 --priority 1000 --trusted --no-check # first time only
pnpm task release test                     # all channels, host platform only
pnpm task release test cli adapters        # selected channels
pnpm task release test --serve             # refresh and serve at the configured dev URL
clara update --registry dev                # install the test command
```

If `dev` is missing or disabled, `release test` fails before building and names
the hub panel **Store** or adding it with the command above. Use `--no-check`
before the first `--serve` because the server is not running yet; once serving,
the normal `registry add` check works. `release test` takes no `--host` or
`--port`. `--serve` binds loopback for a loopback dev URL and `0.0.0.0` on the
URL's port for a concrete non-loopback URL; wildcard hosts such as `0.0.0.0` and
`https://` URLs are rejected, and startup warns when serving beyond loopback
because the server has no authentication.

Each supplied channel replaces its latest test release while other channels are
preserved. Versions are prereleases of the next patch, such as
`0.1.6-dev.<timestamp>`, so they sort above the current live release and below
the next stable live release. The store signs its indexes and core installer
projection with the local dev key at `<config>/dev-signing-key.pem` (mode
`0600`) and updates only the existing `dev` source's public key in the shared CLI
config, preserving its URL and priority/trust/enabled settings. It publishes core,
interfaces (desktop and terminal), adapters, and themes with only the built
target artifacts. Bare `clara update` resolves configured sources, so a trusted
`dev` source at priority `1000` shadows `official`; `clara update --registry dev`
verifies the signed dev store and installs the test command. `dev-store` is the
underlying generator:

```bash
pnpm --filter @clara/registry-site exec tsx src/cli.ts dev-store \
  --input <json> --dev-key --configure-dev --base-url http://127.0.0.1:8799/v1
```

`--configure-dev` requires an existing `dev` source and updates only its public
key; `--base-url` sets the generated store's base URL.

The legacy adapter-only flow remains:

```bash
pnpm build:adapters                         # writes dist/adapters/<kind>/*.tar.gz
pnpm dev:registry                           # build and serve on :8799
```

That older build is partial and unsigned: interfaces is omitted, the core
section is present but empty (the master schema requires it), and only adapters
(found in `dist/adapters`) and themes are published. It serves at
`http://127.0.0.1:8799/v1`:

```bash
clara registry add dev http://127.0.0.1:8799/v1 --trusted
```

Use `--adapters <dir>`, `--themes <dir>`, `--out <dir>`, `--host`, and `--port`
to override paths. `--build-only` writes the tree without serving it.

## Cloudflare prerequisites

- A Pages project named `clara-registry` with the custom domain
  `registry.kalenmichael.com`.
- `CLOUDFLARE_API_TOKEN` with Pages edit permission for the account.
- `CLOUDFLARE_ACCOUNT_ID` for that account.
- `CLARA_RELEASE_SIGNING_KEY`, the Ed25519 private key in PEM form. The public
  key is derived and written to `v1/public-key.txt`.

`build:release` requires the signing key. `check` verifies the full hash chain,
both index signatures, the installer projection, installer substitutions,
artifact metadata, required sections, and cache headers.

Release workflows publish artifacts only. Build and deploy the registry locally
with the commands above, or dispatch
[`.github/workflows/registry-releases.yml`](../../.github/workflows/registry-releases.yml)
manually from GitHub Actions.
