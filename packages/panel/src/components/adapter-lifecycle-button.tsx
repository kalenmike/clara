import { CircleNotchIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { PanelHarness, PanelSshLink, PanelSshLinkAdapter } from '@clara/shared-types'

/** The reverse forward that carries an adapter, when the hub controls it over SSH. */
export type AdapterForward = {
  link: PanelSshLink
  adapter: PanelSshLinkAdapter
}

/**
 * Start or Stop, chosen by state. An adapter on a hub-owned reverse forward is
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
  if (!forward && local) {
    const starting = localPending === `adapter:start:${harness.id}`
    const stopping = localPending === `adapter:stop:${harness.id}`
    const busy = localPending !== undefined

    if (starting || stopping) {
      return (
        <Button type="button" variant="outline" size="xs" className="w-full" disabled>
          <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
          {starting ? 'Starting…' : 'Stopping…'}
        </Button>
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
    const verb = harness.online ? 'stop' : 'start'
    return (
      <span
        className="block"
        title={`Run "clara adapters ${verb} ${harness.kind}" on the machine that runs it.`}
      >
        <Button type="button" variant="outline" size="xs" className="w-full" disabled>
          {harness.online ? 'Stop' : 'Start'}
        </Button>
      </span>
    )
  }

  const { link, adapter } = forward
  const starting = pending === `start:${link.id}:${adapter.harnessId}`
  const stopping = pending === `stop:${link.id}:${adapter.harnessId}`
  const busy = pending !== undefined
  const transitional = adapter.state === 'starting' || adapter.state === 'stopping'
  const running = adapter.state === 'running' || adapter.state === 'starting'
  const forwardUp = link.state === 'open' || link.state === 'running'

  if (starting || stopping || transitional) {
    const label = starting || adapter.state === 'starting' ? 'Starting…' : 'Stopping…'
    return (
      <Button type="button" variant="outline" size="xs" className="w-full" disabled>
        <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
        {label}
      </Button>
    )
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
        title="Stop this adapter only. The reverse forward stays open."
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
      title={
        forwardUp ? 'Start this adapter.' : 'Start the reverse forward, then start this adapter.'
      }
      onClick={() => onStart(forward)}
    >
      Start
    </Button>
  )
}
