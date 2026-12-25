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

Once connected, `HarnessSetup` finds the harnesses installed on the hub's machine
and installs the adapter for one of them:

```ts
const harnesses = new HarnessSetup({ client: () => clara.client })
await harnesses.detect()
await harnesses.connect('claude')
```

`ProjectSetup` then turns a folder into a first Space and project:

```ts
const projects = new ProjectSetup({ client: () => clara.client })
const first = await projects.create({ directory: '/home/kim/app' })
```

`HarnessSetup` never installs a harness itself; each entry carries an `installUrl` instead.

## Entry points

- `@clara/sdk-onboarding`: the `Onboarding` controller and the `OnboardingHost`
  interface. `createCommandHost` builds a host from any function that can run
  `clara onboard <action>`, such as a native bridge.
- `@clara/sdk-onboarding/node`: a host that runs the installed `clara` command.
- `@clara/sdk-onboarding/react`: the `useOnboarding`, `useHarnessSetup`, and
  `useProjectSetup` hooks.

## Rules

- A client pairs without a code only while creating the hub account or
  completing a password reset. No action pairs with a hub that has an owner.
- `onLogin` receives a revocable panel login. Do not store the password.
