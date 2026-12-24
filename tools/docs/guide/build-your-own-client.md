---
title: Build your own client
description: Connect a custom web, mobile, desktop, or terminal frontend to a Clara hub.
sidebar_position: 20
---

# Build your own client

The Clara web client is built on reusable packages:

- `@clara/sdk` — connection lifecycle, pairing, encrypted transport, events,
  chat state, settings sync, and push primitives.
- `@clara/sdk-react` — React providers and hooks, plus TanStack Query
  invalidation.
- `@clara/sdk-onboarding` — first-run setup without a user interface, for clients
  that run on the hub's computer. It creates the hub account and pairs without a
  code. Browsers cannot use it.

The packages are framework-agnostic in the core. A custom frontend can use the
core directly, or mount the React bindings.

## Connect

```ts
import { connectClara } from '@clara/sdk'
import { createBrowserDeviceStore } from '@clara/sdk/browser'
import { capturePairingLink } from '@clara/sdk/browser'

// Read a `#clara1_…` link before the router rewrites the URL.
capturePairingLink()

const clara = await connectClara({
  pairing: 'clara1_…',
  storage: createBrowserDeviceStore(),
  relayWsUrl: import.meta.env.VITE_CLARA_WS_URL,
})
```

A pairing link wins over the stored device. Without a code, `connectClara` boots
the device already saved on this browser. The SDK verifies the hub's wire
protocol and fails with an actionable error if the hub and client releases do
not match.

## List, create, and prompt

```ts
const spaces = await clara.spaces.list()
const project = spaces.flatMap((space) => space.projects)[0]
const location = project?.locations[0]
if (!location) throw new Error('Add a Project and Location first')

const thread = await clara.threads.create({
  location: { directory: location.directory },
  harnessID: location.harnessID,
})

await clara.threads.prompt({
  threadID: thread.id,
  text: 'Summarize the open work.',
})
```

`clara.client` is the full typed API client for every `/v1` resource. The
facade namespaces are aliases, not a second API.

## Stream events

```ts
const controller = new AbortController()

for await (const event of clara.events.subscribe({
  harnessID: thread.harnessID,
  signal: controller.signal,
})) {
  if (event.type === 'thread.text.delta') {
    append(event.data.delta)
  }
}
```

One stream carries one harness. Open one stream per online harness when a
screen needs events from several.

## Connection control

```ts
clara.connection.status()
clara.connection.subscribe(() => render(clara.connection.snapshot()))

await clara.connection.reconnect()
clara.connection.disconnect()
```

`control.fetch` reaches typed surfaces over the same encrypted connection, and
`control.send` accepts a raw wire action.

## Terminal clients

A terminal client can pair, keep a device, list Spaces and Projects, open
threads, send prompts, stream events, and answer approvals from Node 22 or
newer. It uses the same framework-free core, so a TUI needs no React and no
browser.

```ts
import { connectClara, createFileDeviceStore } from '@clara/sdk/node'

const clara = await connectClara({
  pairing: process.env.CLARA_PAIRING_CODE,
  storage: createFileDeviceStore(),
})
```

`createFileDeviceStore()` keeps the paired device in the SDK state directory, so
later runs boot without a code. Set `CLARA_DEVICE_STORE` to choose another file.

### Run the example

`examples/minimal-tui` is a copyable terminal client. Check it offline first:

```bash
pnpm --filter @clara/example-minimal-tui start -- --self-check
```

Then print a code from the hub and pair:

```bash
clara clients pair
pnpm --filter @clara/example-minimal-tui start -- --pair "<code>"
```

It streams assistant text and tool events, sends prompts, and surfaces
permission requests. `/pending` lists them, and `/allow`, `/always`, and
`/reject` reply through the permission API.

### Install the preview packages

The SDK and its sibling packages are not on npm yet. A tester can install the
five tarballs built by `pnpm packages:pack`, or install `@clara/sdk@preview`
from a local Verdaccio registry started with `pnpm packages:registry` and filled
by `pnpm packages:publish:local`. Install the packages together, because their
manifests reference each other by version.

### Keep the device key safe

A terminal client keeps the device key in a file with owner-only permissions
unless it supplies a keychain-backed secret store. Treat that file like an SSH
private key: do not commit it or share it, and keep its directory private. A
custom client can pass an OS keychain store so the raw key never lives in the
file.

See the [developer documentation](/internals/) for command details and the
protocol reference.

## Settings and push

Settings sync is generic. Declare your categories, standalone scopes, and
field readers/appliers; the SDK owns revisions, dirty keys, debounced pushes,
and conflict handling. The SDK does not decide which settings exist.

Web Push belongs to the hub. The browser entry wraps the Push API and service
worker lookup, and the React provider sends `push.subscribe`,
`push.unsubscribe`, and `push.test` over the sealed connection. Your client still
owns its notification preferences, permission prompts, sounds, and native
notifications.

## React bindings

```tsx
import { ClaraProvider, useClara } from '@clara/sdk-react'

export function App() {
  return (
    <ClaraProvider relayWsUrl={import.meta.env.VITE_CLARA_WS_URL}>
      <Spaces />
    </ClaraProvider>
  )
}

function Spaces() {
  const clara = useClara()
  // query with clara.client, or call clara.spaces.list()
}
```

The example in `examples/minimal-client` is a framework-free Vite application
that pairs, lists, prompts, and streams with only the SDK packages.
