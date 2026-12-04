# Client SDK

Clara's browser runtime is available as two reusable packages:

```text
@clara/api-contract      wire DTOs, event vocabulary, zod schemas
@clara/api-client        low-level typed HTTP + SSE client
@clara/crypto            device keys and E2EE envelopes
@clara/shared-types      wire frames, pairing payloads, protocol version
@clara/sdk               connection, pairing, transport, events, state, facade
@clara/sdk-react         React providers/hooks and TanStack Query wiring
@clara/ui, @clara/theme  presentation
```

The web client is the reference consumer. Any other frontend can pair with a
hub, list spaces, projects, and sessions, send prompts, and stream events without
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
const session = await clara.sessions.create({ location: { directory } })
await clara.sessions.prompt({ sessionID: session.id, text: 'Hello' })

for await (const event of clara.events.subscribe({ harnessID })) {
  // typed ClaraEvent
}

clara.connection.status()
await clara.connection.reconnect()
clara.control.fetch('/v1/hub-panel/…')
```

The resource namespaces are typed aliases over `@clara/api-client`
(`spaces = client.space`, `sessions = client.session`, and so on). A Space owns
its Projects, so a Project and its Locations are reached through
`client.space.project` (`add`, `update`, `removeLocation`, `location.update`).
`client.space.update` sets the container metadata such as name, icon, and startup
script; `client.space.project.update` sets a Project label or default Location,
and the web UI does not expose an inline Project rename. The full low-level
client stays available as `clara.client` and through `@clara/api-client` types
re-exported by `@clara/sdk`.

`control` preserves the escape hatches the bundled hub panel and typed surfaces
need:

- `control.fetch` — path-based fetch over the same E2EE session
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
`@clara/sdk/node` exports the memory store and Node defaults. A frontend may
inject `presence` and `scheduleNotify`; the web client keeps its notification
and activity tracking in `apps/web` and passes them in.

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

`chatStore` keeps one snapshot per session and batches notifications. The event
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

Both packages are workspace-private during development. They expose source for
in-repo consumers and build ESM plus `.d.ts` through `tsup`; `publishConfig`
switches exports to `dist` when the packages are packed or published.

## Boundaries

`pnpm check:boundaries` enforces:

- `@clara/sdk` does not import React, TanStack Query, Tauri, `apps/*`, the hub
  server, the engine, adapters, or a harness SDK.
- `@clara/sdk-react` may import React, TanStack Query, and `@clara/sdk`, but not
  `apps/*` or server packages.
- `examples/minimal-client` imports only the SDK packages and relative files.

## Not covered

- interactive PTY or shell sessions
- desktop adapter-host and Tauri runtime
- PWA/service-worker registration
- app-specific query hooks, routing, and UI
- stored notification preferences and sounds
