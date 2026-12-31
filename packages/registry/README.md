# `@clara/registry`

Shared registry foundation for the Clara CLI, hub, web client, and the
registry site. It owns the local registry config, the wire-document schemas,
the hash chain, the verified source client, and resolution.

This package is private and exports TypeScript source:

```json
{
  "exports": {
    ".": "./src/index.ts",
    "./config": "./src/config.ts",
    "./schema": "./src/schema.ts",
    "./client": "./src/client.ts",
    "./resolver": "./src/resolver.ts",
    "./version": "./src/version.ts",
    "./platform": "./src/platform.ts",
    "./types": "./src/types.ts",
    "./verify": "./src/verify.ts",
    "./query": "./src/query.ts"
  }
}
```

## Naming contract

- Registry source ids: `official` (hosted) and `dev` (local).
- Provider id: `clara`; display name `Clara`.
- A source URL always ends at `/v1`. `normalizeRegistryBaseUrl` appends it when
  missing.
- Config file: `~/.config/clara/config.json`, or
  `$CLARA_CONFIG_DIR/config.json`.
- Never use "workspace" for a Clara domain object.

## Config

```ts
import {
  readRegistryConfig,
  writeRegistryConfig,
  defaultRegistryConfig,
  createDevRegistrySource,
} from '@clara/registry'

const config = readRegistryConfig()
// {
//   schemaVersion: 1,
//   registries: {
//     official: {
//       url: 'https://registry.kalenmichael.com/v1',
//       priority: 100,
//       trusted: true,
//       enabled: true
//     }
//   },
//   install: { keepVersions: 3 } // optional; absent unless set
// }
```

`install.keepVersions` is an optional positive integer that bounds local
installed-version retention per package (core, desktop, terminal, and each
adapter kind separately). It defaults to `DEFAULT_INSTALL_KEEP_VERSIONS` (`3`)
when the section, setting, or config file is absent or unreadable. Config
validation rejects a non-object `install` or a non-positive/non-integer
`keepVersions` with a path ending in `install.keepVersions`.

```ts
import { installKeepVersions, readInstallKeepVersions } from '@clara/registry'

installKeepVersions(config) // configured value or 3
readInstallKeepVersions() // reads config.json without seeding or rewriting; falls back to 3
```

`readRegistryConfig({ path?, env?, seed? })`:

- reads and validates the file;
- seeds `defaultRegistryConfig()` atomically when missing (`seed: false` throws
  instead);
- writes the file with mode `0600` and its directory with mode `0700`;
- rejects invalid JSON, unknown schema versions, bad source ids, bad URLs,
  non-integer priorities, and invalid `install` settings with a
  `RegistryConfigError` carrying the file path.

`writeRegistryConfig(config, { path?, env? })` validates, normalizes, and
replaces the file atomically. The same source fields are accepted for `dev`:

```ts
const config = defaultRegistryConfig()
config.registries.dev = createDevRegistrySource('http://127.0.0.1:8799')
// priority 1000, trusted, enabled, url ends with /v1
writeRegistryConfig(config)
```

`createDevRegistrySource` builds the source object; it does not write the config
itself. Callers that update an existing `dev` source's signing key
(`release test`, `registry --build`, and `dev-store --configure-dev`) require a `dev` source to
already exist and preserve its URL, priority, trust, and enabled settings.

URL rules:

- HTTPS is required, except HTTP is allowed for loopback hostnames and IP
  literals on loopback, private (RFC1918), link-local, Tailscale/CGNAT
  (`100.64.0.0/10`), and IPv6 ULA/link-local ranges; public HTTP, wildcard
  addresses such as `0.0.0.0`, and ordinary non-local HTTP hostnames are
  rejected;
- credentials, query strings, and fragments are rejected for source URLs;
- trailing slashes are removed.

Helpers: `registryConfigDir`, `registryConfigPath`, `registrySources`,
`enabledRegistrySources`, `findRegistrySource`, `validateRegistryConfig`,
`defaultRegistryConfig`, `createDevRegistrySource`, `installKeepVersions`,
`readInstallKeepVersions`, `DEFAULT_INSTALL_KEEP_VERSIONS`.

## Wire documents

All documents have `schemaVersion: 1`. Under a source base (`.../v1`):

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

- top level (`section` is `core`): `packages: { [product]: ref }`;
- top level (`section` is not `core`): `providers: { [provider]: ref }`;
- provider-scoped package list: `provider` plus `packages: { [product]: ref }`.

Core is provider-less. Every other section requires a provider.

Every parent reference is `{ url, sha256 }`. The SHA-256 covers the exact child
bytes. URLs may be absolute or relative to the parent document.

Artifact and download shapes:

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

Sections: `core`, `interfaces`, `adapters`, `plugins`, `themes`. Provider
metadata is `{ id, name, homepage?, publicKey? }`.

Parsers throw `RegistryValidationError` with a field path:

```ts
import {
  parseRegistryMasterIndex,
  parseRegistrySectionIndex,
  parseRegistryProviderIndex,
  parseRegistryPackageManifest,
  parseRegistryVersionManifest,
} from '@clara/registry'
```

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

- Every child is SHA-256 checked against its parent reference.
- `index.json.sig` and `core/index.json.sig` are detached Ed25519 signatures
  over the exact JSON bytes, base64 encoded.
- Public keys may be PEM or base64 SPKI. Config stores the key in
  `registries.<id>.publicKey`.
- If a source has a `publicKey`, a missing or bad signature makes the source
  `invalid`.
- A source without a key loads normally and is reported as `unsigned`.
- Official is signed when its configured key is present.

Low-level helpers:

```ts
import {
  sha256Hex,
  verifySha256,
  parsePublicKey,
  isValidPublicKey,
  verifyDetachedSignature,
  assertDetachedSignature,
} from '@clara/registry'
```

Artifact bytes are verified when downloaded, not during index loading, so a
complete registry load does not download every artifact.

## Source client

```ts
import { RegistrySourceClient } from '@clara/registry'

const client = new RegistrySourceClient({
  source: config.registries.official && {
    id: 'official',
    ...config.registries.official,
  },
  fetchImpl: fetch, // injectable for tests
  cacheDir: '/path/cache', // optional disk cache
  cacheTtlMs: 5 * 60_000,
  timeoutMs: 15_000,
  allowStale: true, // serve expired cache if the network fails
})
```

Fetches send `accept: application/json`, `cache: no-store`, and
`user-agent: clara-registry`, with a timeout and a maximum document/artifact
size. Successful documents are cached in memory and, when `cacheDir` is set, on
disk with owner-only files.

Methods:

- `fetchMasterIndex()` — verified signature when a key is configured;
- `fetchSectionIndex(ref, parentUrl, { signed? })`;
- `fetchProviderIndex(ref, parentUrl)`;
- `fetchPackageManifest(ref, parentUrl)`;
- `fetchVersionManifest(ref, parentUrl)`;
- `fetchArtifact(artifact, parentUrl)` — size and hash checked;
- `fetchTheme(theme, parentUrl)`;
- `fetchPlugin(plugin, parentUrl)` — size and hash checked;
- `fetchInstallScript(script, parentUrl)`;
- `health()` — `ok`, `unreachable`, `invalid`, `unsigned`, or `stale`, with
  `checkedAt`, counts, and errors;
- `clearCache()`.

## `RegistrySet`

`RegistrySet` loads every enabled source in parallel, isolates source failures,
and resolves candidates across sources.

```ts
import { detectPlatformTarget, readRegistryConfig, RegistrySet } from '@clara/registry'

const config = readRegistryConfig()
const registry = new RegistrySet({
  config, // or sources: RegistrySource[]
  cacheDir: '/path/cache',
  target: detectPlatformTarget(),
  // fetchImpl, timeoutMs, maxDocumentBytes, maxArtifactBytes,
  // cacheTtlMs, allowStale, now
})

await registry.load() // optional; resolve() also loads
const status = await registry.status()
const result = await registry.resolve('official/clara/adapters/opencode')
```

Static construction: `RegistrySet.fromConfig(config, options)`.

### Queries

`resolve(input, options)` and `search(product, options)` accept:

```text
product
section/product
provider/section/product
registry/provider/section/product
```

Examples:

```ts
await registry.resolve('opencode') // bare search
await registry.resolve('adapters/opencode') // section/product
await registry.resolve('clara/adapters/opencode') // provider/section/product
await registry.resolve('official/clara/adapters/opencode')
await registry.resolve('core/theme-default')
```

A structured query is also accepted:

```ts
await registry.resolve({ registry: 'official', section: 'core', product: 'theme-default' })
```

Options: `target`, `version` (exact or `^`/`~`/wildcard range),
`includePrerelease`, `allVersions`.

`RegistryResolution`:

```ts
{
  ;(query,
    queryText,
    ambiguous, // bare product matches more than one coordinate
    coordinates, // ['clara/adapters/opencode', ...]
    candidate, // the winner (undefined when ambiguous)
    selected, // alias of candidate
    candidates, // every accepted candidate, including shadowed ones
    shadowed, // [{ candidate, by: { source, version } }]
    ignored, // untrusted `clara` packages
    sources) // loaded source ids
}
```

A `RegistryCandidate` exposes `source`, `provider?`, `section`, `product`,
`version`, `package`, `manifest`, `manifestUrl`, `artifacts`, `artifact`,
`target`, `themes`, `plugins`, `matchedPlugins`, `priority`, `trusted`, `signed`,
`stale`, `fromCache`, `selected`, and `shadowedBy?`.

Download with the set so relative URLs resolve against the version manifest:

```ts
const candidate = result.candidate!
const artifact = await registry.fetchArtifact(candidate)
const script = await registry.fetchInstallScript(candidate)
const theme = await registry.fetchTheme(candidate, candidate.themes[0]!)
const plugin = await registry.fetchPlugin(candidate, candidate.matchedPlugins[0]!)
```

### Ownership, priority, and shadowing

- Provider `clara` is owned by source `official`.
- An untrusted source that publishes provider `clara` has its packages reported
  in `ignored` with reason `untrusted-provider-owner`.
- A trusted source may shadow `clara`; priority decides the winner.
- Higher `priority` wins.
- Ties prefer `official`, then the lexicographically smaller source id.
- Losing candidates stay in `candidates` and are described in `shadowed`.
- A bare product search that matches multiple provider/section coordinates sets
  `ambiguous: true` and returns no `candidate`.

### Platform and version helpers

```ts
import {
  detectPlatformTarget, // e.g. linux-x64
  matchesTarget, // any/*/noarch/platform-prefix/exact
  selectTargetArtifact,
  filterTargets,
  compareVersions,
  sortVersionsDescending,
  latestVersion,
  selectVersion,
  versionSatisfies,
} from '@clara/registry'
```

Plugin entries carry an optional `target`; `matchedPlugins` is filtered for the
resolution target.

## Guide for the other subagents

- **B (registry site):** build with the exported document types and validate
  with the `parseRegistry*` functions. Hash each child with `sha256Hex` before
  writing its parent ref, and sign the master and core indexes with Ed25519.
- **C (CLI):** use `readRegistryConfig` / `writeRegistryConfig` for
  `~/.config/clara/config.json`; construct `RegistrySet` with `cacheDir`; use
  `status`, `resolve`, `fetchArtifact`, and `fetchInstallScript`. Add `dev` with
  `createDevRegistrySource`.
- **D (hub):** the same `RegistrySet` API works on the hub. Pass a hub-owned
  cache directory, call `status()` for diagnostics, and read `ignored` /
  `shadowed` for the panel. Do not duplicate config or signature logic.

## Tests

```bash
pnpm --filter @clara/registry test
pnpm --filter @clara/registry typecheck
```

Tests use an in-memory fixture with real SHA-256 chains and real Ed25519
signatures; no network is used.
