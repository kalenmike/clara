# @clara/sdk

Framework-agnostic client runtime for Clara hubs. It composes
`@clara/api-client`, `@clara/crypto`, and `@clara/shared-types` into one
connection, a typed resource facade, and a stream.

```ts
import { connectClara } from '@clara/sdk'
import { createBrowserDeviceStore } from '@clara/sdk/browser'

const clara = await connectClara({
  pairing: 'clara1_…',
  storage: createBrowserDeviceStore(),
  relayWsUrl: import.meta.env.VITE_CLARA_WS_URL,
})

await clara.projects.list()
const session = await clara.sessions.create({ location: { directory } })
await clara.sessions.prompt({ sessionID: session.id, text: 'Hello' })

for await (const event of clara.events.subscribe({ harnessID })) {
  console.log(event.type)
}
```

## Entry points

- `@clara/sdk` — connection, transport, pairing, device store, events, chat
  store, settings-sync engine, query keys, and the typed facade.
- `@clara/sdk/browser` — IndexedDB device storage, address-bar pairing capture,
  browser timers, and Web Push primitives.
- `@clara/sdk/node` — a file-backed and memory device store, Node platform
  defaults, and a hostname device label.

## Lifecycle

`connectClara` pairs a code or boots the stored device. Use
`createClaraRuntime` when a host needs to observe boot state and boot later.

```ts
import { createClaraRuntime } from '@clara/sdk'

const runtime = createClaraRuntime({ storage })
runtime.connection.subscribe(() => {
  console.log(runtime.snapshot.status)
})
await runtime.boot()
```

`connection.reconnect()` re-probes the hub without dropping a working client
when the probe fails. `connection.disconnect()` clears the stored device.

## Escape hatches

`clara.control` exposes the encrypted session to typed surfaces:

- `fetch` — path-based fetch over the same transport
- `send` — send a wire action
- `subscribePush` — observe sealed push status
- `requestSync` — issue a settings-sync action

`clara.client` is the full `ClaraClient` from `@clara/api-client`. The SDK also
re-exports `@clara/api-contract` values/types and `@clara/api-client` types.

## Node and terminal clients

`@clara/sdk/node` runs the same runtime in Node 22 and newer:

```ts
import { connectClara, createFileDeviceStore } from '@clara/sdk/node'

const clara = await connectClara({
  pairing: process.env.CLARA_PAIRING_CODE,
  storage: createFileDeviceStore(),
})
```

The file store keeps the paired device under `CLARA_DEVICE_STORE`, then
`%LOCALAPPDATA%\clara\device.json` on Windows, then
`$XDG_STATE_HOME/clara/device.json` or `~/.local/state/clara/device.json` on
POSIX. On POSIX it creates the directory `0700`, writes the file `0600`, and
tightens a pre-existing group/world-accessible directory to `0700`; Windows
relies on the user profile ACLs. Pass `onWarning` to receive a message when a
file or directory cannot be tightened.

The raw device key is written to that file unless you pass an injected
`secrets` store. `StoredDevice.key` is a non-extractable `CryptoKey`; the file
store receives the raw key through the optional `saveSecret` contract so it can
persist it. A key file is only as protected as its filesystem permissions and is
equivalent to a private key file; supply a keychain-backed `ClaraSecretStore`
when you need more. The browser's non-extractable IndexedDB key remains the
stronger default where a browser is available.

Presence is optional; a terminal client that supplies no `ClaraPresence` sends a
bare heartbeat ping.

References:

- `examples/minimal-tui` — a copyable terminal client with pairing, prompts,
  event streaming, and approvals.
- `docs/architecture/client-protocol.md` — the language-independent protocol and
  conformance vectors for non-TypeScript clients.

## Settings and push

The settings engine is generic. A frontend defines its categories, fields, and
preference store; the SDK owns revisions, dirty keys, debounced pushes, and
conflicts. Browser push primitives live in `@clara/sdk/browser`; the frontend
owns notification preferences, permission prompts, sounds, native
notifications, and service-worker registration.

## Boundaries

`@clara/sdk` must not import React, TanStack Query, `apps/*`, the hub server, the
engine, adapters, Tauri, or a harness SDK. `pnpm check:boundaries` enforces it.
