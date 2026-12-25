# Client SDK

Clara's client runtime is available as reusable packages:

```text
@clara/api-contract      wire DTOs, event vocabulary, zod schemas
@clara/api-client        low-level typed HTTP + SSE client
@clara/crypto            device keys and E2EE envelopes
@clara/shared-types      wire frames, pairing payloads, protocol version
@clara/sdk               connection, pairing, transport, events, state, facade
@clara/sdk-react         React providers/hooks and TanStack Query wiring
@clara/sdk-onboarding    headless first-run setup for clients on the hub machine
@clara/ui, @clara/theme  presentation
```

The web client is the reference consumer. Any other frontend can pair with a
hub, list spaces, projects, and threads, send prompts, and stream events without
importing `apps/web` code.

## Layers

`@clara/sdk` composes the lower-level packages. It does not replace them:

- `@clara/api-client` remains the fetch/SSE SDK for `/v1`. The SDK builds one
  client over the encrypted WebSocket's fetch shim.
- `@clara/crypto` owns key derivation and sealing. The SDK never derives keys
  itself.
- `@clara/shared-types` owns wire frames and the protocol version. The SDK
  transports and validates them.

`@clara/sdk-react` is optional. Core state is framework-agnostic and exposes
`subscribe`/`getSnapshot`, so a non-React client can render it directly.

## Core modules

| Module          | Responsibility                                                                  |
| --------------- | ------------------------------------------------------------------------------- |
| `connection`    | pair, enroll, store, boot, reconnect, disconnect, grant refresh, status         |
| `transport`     | E2EE WebSocket, fetch shim, SSE, push status, sync actions, pacing              |
| `device-store`  | the `ClaraDeviceStore` interface, a browser IndexedDB store, and a memory store |
| `pairing`       | pairing-payload validation and browser link capture                             |
| `events`        | per-harness stream supervision and aggregate stream state                       |
| `chat`          | the framework-agnostic `chatStore` snapshot reducer                             |
| `settings-sync` | the generic revision/pull/push engine; the frontend supplies fields             |
| `push`          | the browser Web Push primitives; the frontend supplies notification settings    |
| `query-keys`    | shared TanStack Query key conventions                                           |
| `facade`        | `connectClara`, typed resource namespaces, and escape hatches                   |

## Public API

```ts
import { connectClara } from '@clara/sdk'
import { capturePairingLink, createBrowserDeviceStore } from '@clara/sdk/browser'

const clara = await connectClara({
  pairing: 'clara1_…',
  storage: createBrowserDeviceStore(),
  relayWsUrl: import.meta.env.VITE_CLARA_WS_URL,
  onStatus: (status) => {},
})

const spaces = await clara.spaces.list()
await clara.spaces.project.add({
  spaceID: spaces[0]?.id ?? '',
  harnessID,
  directory,
})
const thread = await clara.threads.create({ location: { directory } })
await clara.threads.prompt({ threadID: thread.id, text: 'Hello' })

for await (const event of clara.events.subscribe({ harnessID })) {
  // typed ClaraEvent
}

clara.connection.status()
await clara.connection.reconnect()
clara.control.fetch('/v1/status')
```

The bundled hub panel calls hub `/v1` APIs (such as `/v1/status`, `/v1/logs`,
and `/v1/controls`) through `@clara/api-client` over `control.fetch`, sending the
stored panel login token as `x-clara-panel-session`. The removed `/v1/hub-panel`
tunnel and `/panel/api/v1/*` routes return `404`; there is no separate panel API
transport.

The resource namespaces are typed aliases over `@clara/api-client`
(`spaces = client.space`, `threads = client.thread`, and so on). A Space owns
its Projects, so a Project and its Locations are reached through
`client.space.project` (`add`, `update`, `removeLocation`, `location.update`).
`client.space.update` sets the container metadata such as name, icon, and startup
script; `client.space.project.update` sets a Project label or default Location,
and the web UI does not expose an inline Project rename. The full low-level
client stays available as `clara.client` and through `@clara/api-client` types
re-exported by `@clara/sdk`.

`control` preserves the escape hatches the bundled hub panel and typed surfaces
need:

- `control.fetch` — path-based fetch over the same E2EE connection for panel
  hub `/v1` API calls
- `control.send` — send a typed `ClaraAction`
- `control.subscribePush` — observe sealed push status
- `control.requestSync` — issue a settings-sync action

## Platform adapters

Browser APIs are injectable:

```ts
type ClaraPlatform = {
  webSocket: (url: string, protocols: string[]) => WebSocket
  timers: { setTimeout; clearTimeout; setInterval; clearInterval }
  fetch: typeof globalThis.fetch
  isSecurePage: () => boolean
  presence?: ClaraPresence
  scheduleNotify?: (callback: () => void) => void
}
```

`@clara/sdk/browser` exports the browser defaults, including
`createBrowserDeviceStore`, `capturePairingLink`, and `connectClara`.
`@clara/sdk/node` exports the file-backed and memory stores plus Node defaults.
A frontend may inject `presence` and `scheduleNotify`; the web client keeps its
notification and activity tracking in `apps/web` and passes them in.

## First-run setup

`@clara/sdk-onboarding` lets a client on the hub machine create the hub account
and pair without a code. It is separate from `@clara/sdk` because a browser
cannot use it. The `Onboarding` controller has no user interface: it publishes a
`step`, and the client renders it.

`HarnessSetup` is the step after it: from a connected client it finds harnesses on
the hub machine, installs an adapter, and reports what a harness still needs.
`ProjectSetup` then turns one folder into a first Space and project.

The client supplies an `OnboardingHost`. `createCommandHost` builds one from any
function that runs `clara onboard <action>`: the desktop app passes its Tauri
bridge, and `@clara/sdk-onboarding/node` spawns the command. The optional
`./react` entry holds the `useOnboarding` hook, the only file that may import
React.

## Terminal and non-browser hosts

`@clara/sdk/node` runs a persistent client in Node 22 and newer: a TUI, a CLI,
or a background daemon. Node 22 supplies WebCrypto and a global `WebSocket`. An
older runtime, or a host with a different socket implementation, injects
`platform.webSocket` through `createNodePlatform` instead of failing deep in
the transport with an undefined constructor.

```ts
import { connectClara, createFileDeviceStore } from '@clara/sdk/node'

const clara = await connectClara({
  storage: createFileDeviceStore(),
  pairing: process.env.CLARA_PAIRING_CODE,
})
```

The entry point exports:

- `connectClara` — the Node-default connection, with a memory store, hostname
  device label, and `createNodePlatform`.
- `createFileDeviceStore` — the file-backed `ClaraDeviceStore`.
- `createMemoryDeviceStore` — the process-local store for tests and ephemeral
  clients.
- `createNodePlatform` — Node defaults, including the guarded global
  `WebSocket`.
- `nodeDeviceLabel` — the machine hostname as a device label.
- `ClaraSecretStore` and `FileDeviceStoreOptions` — types for an injected
  secret store and the file store options.

### Device key custody

`StoredDevice.key` is a non-extractable `CryptoKey`, as in the browser. A
non-browser store cannot put that handle in a file, so the store contract adds
an optional `saveSecret(secret: ClaraDeviceSecret)` that receives the raw
base64url key at enrollment; `load` must import it again. Browser stores keep
the `CryptoKey` and do not implement `saveSecret`.

`createFileDeviceStore` writes a versioned JSON file with the metadata and,
unless an injected `ClaraSecretStore` is configured, the raw key. On POSIX it
creates the directory `0700`, writes the file `0600`, tightens a pre-existing
group/world-accessible directory to `0700`, replaces the file atomically through
a temporary rename, and reports a file or directory it cannot tighten through
`onWarning`. Windows relies on the user profile ACLs instead of POSIX modes. An
injected secret store can keep the key in an OS keychain or credential manager
while the JSON file holds only metadata.

A raw key file is only as protected as its filesystem permissions. It is
equivalent to a private key file and should be handled like one. The browser's
non-extractable IndexedDB key remains the stronger default where a browser is
available.

### Default store path

The file store resolves its path in this order:

1. `CLARA_DEVICE_STORE`.
2. `%LOCALAPPDATA%\clara\device.json` on Windows.
3. `$XDG_STATE_HOME/clara/device.json`.
4. `~/.local/state/clara/device.json` on POSIX.

### Presence

Presence is optional. A terminal client that supplies no `ClaraPresence` sends
a bare ping and reports no browser visibility. A client that wants focus or
idle signaling injects its own `presence` into the platform.

### Preview distribution

The SDK chain can be packed or published before npm:

- `pnpm packages:pack` builds the five packages and writes installable
  tarballs.
- `pnpm packages:registry` runs a loopback Verdaccio registry, and
  `pnpm packages:publish:local` publishes a `preview` tag to it.

npm publishing is deferred; the same publish-ready builds switch to it later.
See [development.md](../development.md#preview-client-packages) for the
commands and the tarball set.

## Connection lifecycle

1. A pairing link wins over a stored device.
2. A stored device is loaded with grant-expiry checks, and a local endpoint is
   refreshed through the injected resolver.
3. The transport performs the v4 handshake, and the runtime probes `/v1/info`
   before installing the client.
4. A sealed `ready` grant is adopted and persisted.
5. A manual reconnect re-probes without dropping the current client on failure.
6. Disconnect clears the store, chat state, and the query cache through the
   caller's callbacks.

The runtime verifies `PROTOCOL_VERSION` against the hub's
`ApiInfo.server.protocol`. A mismatch fails with an actionable error instead of
reconnecting forever.

## Events and chat

`chatStore` keeps one snapshot per thread and batches notifications. The event
provider opens one supervised SSE stream per online harness. A stream uses a
15-second heartbeat, a 45-second stall watchdog, and jittered exponential
backoff. A recovery resets message history and marks the other query roots
stale.

`@clara/sdk-react` also owns the event-to-query invalidation map because it is
part of the Clara event vocabulary. A `space.updated` event refreshes the
`spaces` and `archivedSpaces` query keys. The host supplies `onEvent` for UI side
effects such as toasts, and `onRecovered` for a reconnect notice.

## Settings sync

Settings are not preconfigured. A frontend declares its categories, standalone
scopes, and field readers/appliers; the SDK engine owns revisions, dirty keys,
debounced pushes, pulls, and conflicts.

```ts
new ClaraSettingsSyncEngine({
  categories: ['theme', 'preferences'],
  standalone: ['orchestratorMode'],
  fields: { theme: [/* read/apply */] },
  standaloneFields: { orchestratorMode: {/* read/apply */} },
  request: (action) => control.requestSync(action),
  readPreferences,
  writePreferences,
  onStatus,
  intervalMs,
})
```

`ClaraSettingsSyncProvider` supplies the provider-level status, toggles,
interval, and `notifyLocalChange` to a React frontend.

## Push

The hub owns Web Push delivery; the SDK owns the browser subscription handshake
and the sealed push actions. `@clara/sdk/browser` wraps the Push API and service
worker registration lookup. `ClaraPushProvider` reconciles the subscription
with `control.send({ type: 'push.subscribe' | 'push.unsubscribe' | 'push.test' })`
and exposes the push status count.

A frontend still owns its notification preferences, permission prompts, sounds,
native notifications, and the service-worker registration lifecycle.

## Packaging

The packages are workspace-private in source. They expose source for in-repo
consumers and build ESM plus `.d.ts` through `tsup`; `publishConfig` switches
exports to `dist` when a package is packed or published. The five-package SDK
chain is publish-ready now: `pnpm packages:pack` writes tarballs and
`pnpm packages:publish:local` publishes a preview version to a loopback
Verdaccio registry, while the source manifests stay `private: true`. npm
publishing is a later switch. See
[development.md](../development.md#preview-client-packages).

## Boundaries

`dependency-cruiser.config.mjs` owns the import-graph boundaries.
`pnpm check:boundaries` runs dependency-cruiser with that config over `apps`,
`packages`, `tools`, and `examples`, then runs residual non-graph guards for
package manifest declarations, the OpenCode `/api/` literal, Cloudflare feature
literal paths, and the `node:` protocol on the TUI surfaces. The graph rules
enforce harness SDK containment, import allowlists for the SDK, SDK React,
examples, and terminal, app-relative import isolation, and isolation of the
Cloudflare deployment feature behind its loader:

- `@clara/sdk` does not import React, TanStack Query, Tauri, `apps/*`, the hub
  server, the engine, adapters, panel, UI, Lab, or a harness SDK.
- `@clara/sdk-react` may import React, TanStack Query, and `@clara/sdk`, but not
  `apps/*`, Tauri, harness SDKs, or server packages.
- `examples/minimal-client` imports only the SDK packages and relative files;
  `examples/minimal-tui` imports only `@clara/sdk`, relative files, and
  `node:` built-ins.
- `apps/tui` imports only `@clara/sdk`, Ink, React, string-width, test helpers,
  relative files, and `node:` built-ins, never other app source.
- `@opencode/client` may be imported only under `apps/adapters/opencode`,
  `@anthropic-ai/claude-agent-sdk` only under `apps/adapters/claude`, and the Pi
  SDK is forbidden. Outside the feature directory and tests, code reaches the
  Cloudflare deployment feature only through its loader.

## Not covered

- interactive PTY or shell threads
- the Tauri desktop runtime
- PWA/service-worker registration
- app-specific query hooks, routing, and UI
- stored notification preferences and sounds
- SDKs in other languages are not shipped yet; the
  [client protocol](client-protocol.md) and its conformance vectors let one be
  built
