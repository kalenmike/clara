import type { ClaraHarnessRunnerAction, ClaraHarnessRunnerStatus } from '@clara/api-contract'
import type { PanelHarness } from '@clara/shared-types'
import type { StatusTone } from '@clara/ui/patterns/status-badge'
import type { HarnessDevice } from './harness-devices.ts'
import { harnessIsOnline } from './harness-lifecycle.ts'
import { getPanelHubClient } from './hub-api.ts'

export type DeviceRunnerView = {
  label: string
  tone: StatusTone
  /** The button action, or undefined when the panel cannot drive the runner. */
  action?: ClaraHarnessRunnerAction
  /** Why the state reads the way it does, or what to run instead. */
  hint?: string
  /** Why the panel leaves Start and Stop off for a runner it can read. */
  blocked?: string
}

const HUB_BLOCKED =
  'Start and stop are turned off here for the hub runner. Run "clara runners start" or "clara runners stop" on the hub machine.'

/**
 * The adapters that can speak for a device's runner. Every adapter on the
 * machine publishes its own runner consumer, so actions go to all of them.
 */
export function deviceRunnerTargets(device: HarnessDevice): PanelHarness[] {
  return device.harnesses.filter((harness) => !harness.forgottenAt && harnessIsOnline(harness))
}

export function deviceRunnerView(
  device: HarnessDevice,
  status: ClaraHarnessRunnerStatus | undefined
): DeviceRunnerView {
  if (device.hub) {
    const { action: _action, ...view } = runnerStatusView(status)
    return { ...view, blocked: HUB_BLOCKED }
  }
  if (deviceRunnerTargets(device).length === 0) {
    const kind = device.harnesses[0]?.kind ?? '<kind>'
    return {
      label: 'Offline',
      tone: 'neutral',
      hint: `No adapter on this device is online. Run "clara-adapter-${kind} runner status" on ${device.hostname}.`,
    }
  }
  return runnerStatusView(status)
}

function runnerStatusView(status: ClaraHarnessRunnerStatus | undefined): DeviceRunnerView {
  if (!status) return { label: 'Checking…', tone: 'neutral' }

  switch (status.state) {
    case 'running':
      return status.enabled
        ? { label: 'Running', tone: 'success', action: 'stop' }
        : {
            label: 'Shared',
            tone: 'info',
            action: 'start',
            hint: 'Another consumer on this machine, such as the hub, keeps the runner up.',
          }
    case 'idle':
      return {
        label: 'Idle',
        tone: 'info',
        action: 'stop',
        hint: 'Enabled, waiting for a live harness workspace to serve.',
      }
    case 'stopped':
      return { label: 'Stopped', tone: 'neutral', action: 'start' }
    case 'unsupported':
      return {
        label: 'Unsupported',
        tone: 'warning',
        hint: status.message ?? 'Update the adapter to control its runner from the panel.',
      }
    case 'unavailable':
      return {
        label: 'Unavailable',
        tone: 'warning',
        ...(status.message ? { hint: status.message } : {}),
      }
  }
}

export async function fetchDeviceRunner(
  id: string,
  options: { signal?: AbortSignal } = {}
): Promise<ClaraHarnessRunnerStatus> {
  return getPanelHubClient().harness.runner(
    { id },
    options.signal ? { signal: options.signal } : undefined
  )
}

/**
 * Send one action to every adapter on the device, one at a time, so the last
 * report reflects the machine after every adapter has acted. The call fails
 * only when every adapter refused.
 */
export async function runDeviceRunnerAction(
  ids: readonly string[],
  action: ClaraHarnessRunnerAction
): Promise<ClaraHarnessRunnerStatus> {
  const client = getPanelHubClient()
  let last: ClaraHarnessRunnerStatus | undefined
  let failure: unknown
  for (const id of ids) {
    try {
      last = await client.harness.runnerAction({ id, action })
    } catch (cause) {
      failure ??= cause
    }
  }
  if (last) return last
  throw failure ?? new Error('No adapter on this device is online.')
}
