# @clara/sdk-onboarding

First-run setup for a Clara client running on the same machine as the hub,
without a user interface. It finds the hub, creates its account, and pairs the
client, so nobody copies a code between a terminal and an app.

Browsers cannot reach a machine's own commands, so a web client has no use for
this package. Desktop, terminal, and Electron clients do.

```ts
import { createFileDeviceStore } from '@clara/sdk/node'
import { createClaraRuntime } from '@clara/sdk'
import { Onboarding } from '@clara/sdk-onboarding'
import { createNodeHost } from '@clara/sdk-onboarding/node'

const clara = createClaraRuntime({ storage: createFileDeviceStore() })
const onboarding = new Onboarding({
  host: createNodeHost(),
  connect: async (code) => {
    if (!(await clara.connect(code))) throw new Error(clara.snapshot.error ?? 'Not connected')
  },
})

onboarding.subscribe(() => render(onboarding.getSnapshot()))
await onboarding.check()
```

Render `snapshot.step`, and call `claim`, `start`, `retry`, `check`, or `useCode`
from the matching screen. `code` means the hub already has an account: show your
own pairing-code form.

## Entry points

- `@clara/sdk-onboarding`: the `Onboarding` controller and the `OnboardingHost`
  interface. `createCommandHost` builds a host from any function that can run
  `clara onboard <action>`, such as a native bridge.
- `@clara/sdk-onboarding/node`: a host that runs the installed `clara` command.
- `@clara/sdk-onboarding/react`: the `useOnboarding` hook.

## Rules

- A client pairs without a code only while creating the hub account or
  completing a password reset. No action pairs with a hub that has an owner.
- `onLogin` receives a revocable panel login. Do not store the password.
