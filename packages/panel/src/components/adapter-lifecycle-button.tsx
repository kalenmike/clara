import { CircleNotchIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { PanelHarness, PanelSshLink, PanelSshLinkAdapter } from '@clara/shared-types'

/** The reverse forward that carries an adapter, when the hub controls it over SSH. */
export type AdapterForward = {
  link: PanelSshLink
  adapter: PanelSshLinkAdapter
}

type LifecycleActions = {
  start: boolean
  stop: boolean
}

/**
 * Which actions the two lifecycle controls offer. Lifecycle is authoritative
 * when present: Starting still allows Stop to reverse intent, Stopping still
 * allows Start, and Error offers both so a failed start or stop can be retried.
 */
function lifecycleActions(harness: PanelHarness): LifecycleActions | undefined {
  const lifecycle = harness.lifecycle
  if (!lifecycle) return undefined
  switch (lifecycle.state) {
    case 'online':
      return { start: false, stop: true }
    case 'offline':
      return { start: true, stop: false }
    case 'starting':
      return { start: false, stop: true }
    case 'stopping':
      return { start: true, stop: false }
    case 'error':
      return { start: true, stop: true }
  }
}

function PendingButton({ label }: { label: string }) {
  return (
    <Button type="button" variant="outline" size="xs" className="w-full" disabled>
      <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
      {label}
    </Button>
  )
}

function ActionButtons({
  harness,
  name,
  actions,
  busy,
  startTitle,
  stopTitle,
  onStart,
  onStop,
}: {
  harness: PanelHarness
  name: string
  actions: LifecycleActions
  busy: boolean
  startTitle: string
  stopTitle: string
  onStart: () => void
  onStop: () => void
}) {
  const start = (
    <Button
      type="button"
      variant="outline"
      size="xs"
      className={actions.start && actions.stop ? 'min-w-0 flex-1' : 'w-full'}
      disabled={busy}
      aria-label={`Start ${name}`}
      title={startTitle}
      onClick={onStart}
    >
      Start
    </Button>
  )
  const stop = (
    <Button
      type="button"
      variant="outline"
      size="xs"
      className={actions.start && actions.stop ? 'min-w-0 flex-1' : 'w-full'}
      disabled={busy}
      aria-label={`Stop ${name}`}
      title={stopTitle}
      onClick={onStop}
    >
      Stop
    </Button>
  )

  if (actions.start && actions.stop) {
    return (
      <div className="flex w-full gap-1.5" data-adapter={harness.id}>
        {start}
        {stop}
      </div>
    )
  }
  return actions.start ? start : stop
}

/**
 * Start or Stop, chosen by lifecycle state when the hub reports it, otherwise
 * by the persisted online flag. An adapter on a hub-owned reverse forward is
 * driven through that forward; the hub opens it first when Start finds it
 * down. An adapter installed on the hub machine is driven directly. Other
 * adapters are run by the service on their own machine.
 */
export function AdapterLifecycleButton({
  harness,
  name,
  forward,
  local = false,
  pending,
  localPending,
  onStart,
  onStop,
  onLocalStart,
  onLocalStop,
}: {
  harness: PanelHarness
  name: string
  forward?: AdapterForward
  /** Whether the adapter runs on the hub machine and the hub can start/stop it. */
  local?: boolean
  pending?: string
  localPending?: string
  onStart: (forward: AdapterForward) => void
  onStop: (forward: AdapterForward) => void
  onLocalStart: () => void
  onLocalStop: () => void
}) {
  const actions = lifecycleActions(harness)

  if (!forward && local) {
    const starting = localPending === `adapter:start:${harness.id}`
    const stopping = localPending === `adapter:stop:${harness.id}`
    const busy = localPending !== undefined

    if (starting || stopping) {
      return <PendingButton label={starting ? 'Starting…' : 'Stopping…'} />
    }

    if (actions) {
      return (
        <ActionButtons
          harness={harness}
          name={name}
          actions={actions}
          busy={busy}
          startTitle="Start this adapter on the hub machine."
          stopTitle="Stop this adapter on the hub machine."
          onStart={onLocalStart}
          onStop={onLocalStop}
        />
      )
    }

    if (harness.online) {
      return (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="w-full"
          disabled={busy}
          aria-label={`Stop ${name}`}
          title="Stop this adapter on the hub machine."
          onClick={onLocalStop}
        >
          Stop
        </Button>
      )
    }

    return (
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="w-full"
        disabled={busy}
        aria-label={`Start ${name}`}
        title="Start this adapter on the hub machine."
        onClick={onLocalStart}
      >
        Start
      </Button>
    )
  }

  if (!forward) {
    const fallbackActions: LifecycleActions = actions ?? {
      start: !harness.online,
      stop: harness.online,
    }
    if (fallbackActions.start && fallbackActions.stop) {
      return (
        <span
          className="block"
          title={`Run "clara adapters start ${harness.kind}" or "clara adapters stop ${harness.kind}" on the machine that runs it.`}
        >
          <ActionButtons
            harness={harness}
            name={name}
            actions={fallbackActions}
            busy
            startTitle={`Run "clara adapters start ${harness.kind}" on the machine that runs it.`}
            stopTitle={`Run "clara adapters stop ${harness.kind}" on the machine that runs it.`}
            onStart={() => undefined}
            onStop={() => undefined}
          />
        </span>
      )
    }
    const verb = fallbackActions.stop ? 'stop' : 'start'
    return (
      <span
        className="block"
        title={`Run "clara adapters ${verb} ${harness.kind}" on the machine that runs it.`}
      >
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="w-full"
          disabled
          aria-label={`${verb === 'stop' ? 'Stop' : 'Start'} ${name}`}
        >
          {verb === 'stop' ? 'Stop' : 'Start'}
        </Button>
      </span>
    )
  }

  const { link, adapter } = forward
  const starting = pending === `start:${link.id}:${adapter.harnessId}`
  const stopping = pending === `stop:${link.id}:${adapter.harnessId}`
  const busy = pending !== undefined
  const forwardUp = link.state === 'open' || link.state === 'running'
  const startTitle = forwardUp
    ? 'Start this adapter.'
    : 'Start the reverse forward, then start this adapter.'
  const stopTitle = 'Stop this adapter only. The reverse forward stays open.'

  if (actions) {
    if (starting || stopping) {
      return <PendingButton label={starting ? 'Starting…' : 'Stopping…'} />
    }
    return (
      <ActionButtons
        harness={harness}
        name={name}
        actions={actions}
        busy={busy}
        startTitle={startTitle}
        stopTitle={stopTitle}
        onStart={() => onStart(forward)}
        onStop={() => onStop(forward)}
      />
    )
  }

  const transitional = adapter.state === 'starting' || adapter.state === 'stopping'
  const running = adapter.state === 'running' || adapter.state === 'starting'

  if (starting || stopping || transitional) {
    const label = starting || adapter.state === 'starting' ? 'Starting…' : 'Stopping…'
    return <PendingButton label={label} />
  }

  if (running) {
    return (
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="w-full"
        disabled={busy}
        aria-label={`Stop ${name}`}
        title={stopTitle}
        onClick={() => onStop(forward)}
      >
        Stop
      </Button>
    )
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      className="w-full"
      disabled={busy}
      aria-label={`Start ${name}`}
      title={startTitle}
      onClick={() => onStart(forward)}
    >
      Start
    </Button>
  )
}
