# @clara/sdk-react

React bindings for `@clara/sdk`. The package owns providers, hooks, and the
event-to-query invalidation map; the connection and transport stay in the core.

```tsx
import { ClaraProvider, ClaraEventsProvider, useClara } from '@clara/sdk-react'

function App() {
  return (
    <ClaraProvider relayWsUrl={import.meta.env.VITE_CLARA_WS_URL}>
      <ClaraEventsProvider harnessIDs={['harness-1']}>
        <Screen />
      </ClaraEventsProvider>
    </ClaraProvider>
  )
}

function Screen() {
  const clara = useClara()
  return <button onClick={() => void clara.projects.list()}>List projects</button>
}
```

## Providers

- `ClaraProvider` creates a runtime, boots the captured pairing link or stored
  device once, and exposes the connection snapshot. It accepts `storage`,
  `platform`, `presence`, `relayWsUrl`, and the connection callbacks used to
  clear or invalidate a query cache.
- `ClaraEventsProvider` opens one supervised stream per harness id, dispatches
  `chatStore`, and invalidates cached queries when a `QueryClient` is supplied.
  The host supplies `onEvent` and `onRecovered` for toasts and other UI effects.
- `ClaraSettingsSyncProvider` runs the generic sync engine. The host supplies
  categories, fields, and a preference store; the SDK supplies status, toggles,
  interval handling, and `notifyLocalChange`.
- `ClaraPushProvider` reconciles the browser's Web Push subscription with the
  connected hub. The host supplies the push preference, permission handlers,
  device class, and optional orchestrator opt-in.

## Hooks

`useClara`, `useClaraConnection`, `useClaraEvents`, `useClaraSettingsSync`, and
`useClaraPush` are available to descendants of the matching provider.

## Boundaries

`@clara/sdk-react` may import React, TanStack Query, and `@clara/sdk`, but not
`apps/*` or server packages.
