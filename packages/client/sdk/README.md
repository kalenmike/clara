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
- `@clara/sdk/node` — a memory device store and Node defaults.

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

## Settings and push

The settings engine is generic. A frontend defines its categories, fields, and
preference store; the SDK owns revisions, dirty keys, debounced pushes, and
conflicts. Browser push primitives live in `@clara/sdk/browser`; the frontend
owns notification preferences, permission prompts, sounds, native
notifications, and service-worker registration.

## Boundaries

`@clara/sdk` must not import React, TanStack Query, `apps/*`, the hub server, the
engine, adapters, Tauri, or a harness SDK. `pnpm check:boundaries` enforces it.
