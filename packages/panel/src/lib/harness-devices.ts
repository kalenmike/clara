import type { HarnessInstallMethod, HostResourceMetrics, PanelHarness } from '@clara/shared-types'
import { harnessHostSummary } from '@clara/shared-types'

/** A device is online while it reports a live sample, not merely paired. */
export type HarnessDeviceStatus = 'online' | 'offline' | 'error'

export type HarnessDeviceConnection = HarnessInstallMethod

export type HarnessDevice = {
  /** Stable grouping key: the host and install method, or the harness id alone. */
  key: string
  hostname: string
  connectionType: HarnessDeviceConnection
  harnesses: PanelHarness[]
  /** The newest live sample reported by any adapter on this device. */
  resources?: HostResourceMetrics
  /** `sampledAt` of the newest sample, kept beside `resources` for display. */
  sampledAt?: string
  status: HarnessDeviceStatus
}

/**
 * Group paired adapters into the machines or containers they run on.
 *
 * Adapters that report the same hostname and install method share one card.
 * An adapter with no usable host identity gets a card of its own, named after
 * its label, because there is nothing safe to merge it with. Forgotten
 * connections are left out entirely.
 */
export function groupHarnessDevices(harnesses: readonly PanelHarness[]): HarnessDevice[] {
  const devices = new Map<string, HarnessDevice>()

  for (const harness of harnesses) {
    if (harness.forgottenAt) continue

    const host = harness.host
    const hostname = host?.hostname?.trim()
    const connectionType = host?.installMethod ?? 'local'
    const key = hostname ? `host:${hostname}:${connectionType}` : `harness:${harness.harnessId}`
    const name = hostname ?? harnessHostSummary(host) ?? harness.label

    const device = devices.get(key)
    if (device) {
      device.harnesses.push(harness)
      offerSample(device, harness.resources)
    } else {
      const created: HarnessDevice = {
        key,
        hostname: name,
        connectionType,
        harnesses: [harness],
        status: 'offline',
      }
      offerSample(created, harness.resources)
      devices.set(key, created)
    }
  }

  for (const device of devices.values()) {
    device.status = deviceStatus(device)
  }

  // Healthiest first; the sort is stable, so first-seen order holds within a status.
  return [...devices.values()].sort(
    (left, right) => DEVICE_STATUS_ORDER[left.status] - DEVICE_STATUS_ORDER[right.status]
  )
}

const DEVICE_STATUS_ORDER: Record<HarnessDeviceStatus, number> = {
  online: 0,
  error: 1,
  offline: 2,
}

/**
 * The newest sample wins even when an older sample came from the adapter that
 * is still online; the card describes the device, not one adapter.
 */
function offerSample(device: HarnessDevice, sample: HostResourceMetrics | undefined): void {
  if (!sample) return
  if (!device.resources || isNewerSample(sample, device.resources)) {
    device.resources = sample
    device.sampledAt = sample.sampledAt
  }
}

function isNewerSample(next: HostResourceMetrics, current: HostResourceMetrics): boolean {
  const nextTime = Date.parse(next.sampledAt)
  const currentTime = Date.parse(current.sampledAt)
  if (Number.isNaN(nextTime)) return false
  if (Number.isNaN(currentTime)) return true
  return nextTime > currentTime
}

function deviceStatus(device: HarnessDevice): HarnessDeviceStatus {
  if (!device.harnesses.some((harness) => harness.online)) return 'offline'
  return device.resources ? 'online' : 'error'
}
