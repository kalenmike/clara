import type {
  HarnessInstallMethod,
  HostResourceMetrics,
  PanelHarness,
  PanelSshLink,
} from '@clara/shared-types'
import { harnessHostSummary } from '@clara/shared-types'

/** A device is online while it reports a live sample, not merely paired. */
type HarnessDeviceStatus = 'online' | 'offline' | 'error'

type HarnessDeviceConnection = HarnessInstallMethod

export type HarnessDevice = {
  /** Stable grouping key: the host and install method, or the harness id alone. */
  key: string
  hostname: string
  connectionType: HarnessDeviceConnection
  harnesses: PanelHarness[]
  /** SSH reverse forward links attached to an adapter on this host. */
  forwards: PanelSshLink[]
  /** The newest live sample reported by any adapter on this device. */
  resources?: HostResourceMetrics
  /** `sampledAt` of the newest sample, kept beside `resources` for display. */
  sampledAt?: string
  status: HarnessDeviceStatus
  /** Set on the machine that runs the hub, whose runner the hub answers for. */
  hub?: HubHost
}

/** Where the hub service runs, as its status snapshot reports it. */
export type HubHost = {
  /** Absent when an older hub does not report it. */
  hostname?: string
  container?: boolean
}

/**
 * Group paired adapters into the machines or containers they run on.
 *
 * Adapters that report the same hostname and install method share one card.
 * An adapter with no usable host identity gets a card of its own, named after
 * its label, because there is nothing safe to merge it with. Forgotten
 * connections are left out entirely.
 *
 * The hub joins the local device with its hostname, or gets a device of its own
 * when it runs alone. An SSH or Docker device never matches: it is a different
 * machine even when the hostname is the same.
 */
export function groupHarnessDevices(
  harnesses: readonly PanelHarness[],
  links: readonly PanelSshLink[] = [],
  hub?: HubHost
): HarnessDevice[] {
  const devices = new Map<string, HarnessDevice>()
  const deviceByHarnessId = new Map<string, string>()

  for (const harness of harnesses) {
    if (harness.forgottenAt) continue

    const host = harness.host
    const hostname = host?.hostname?.trim()
    const connectionType = host?.installMethod ?? 'local'
    const key = hostname ? `host:${hostname}:${connectionType}` : `harness:${harness.harnessId}`
    const name = hostname ?? harnessHostSummary(host) ?? harness.label
    deviceByHarnessId.set(harness.harnessId, key)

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
        forwards: [],
        status: 'offline',
      }
      offerSample(created, harness.resources)
      devices.set(key, created)
    }
  }

  for (const link of links) {
    const deviceKeys = new Set<string>()
    for (const adapter of link.adapters) {
      const key = deviceByHarnessId.get(adapter.harnessId)
      if (key) deviceKeys.add(key)
    }
    for (const key of deviceKeys) {
      const device = devices.get(key)
      if (device && !device.forwards.some((entry) => entry.id === link.id)) {
        device.forwards.push(link)
      }
    }
  }

  if (hub) placeHub(devices, hub)

  for (const device of devices.values()) {
    device.status = deviceStatus(device)
  }

  // Healthiest first; the sort is stable, so first-seen order holds within a status.
  return [...devices.values()].sort(
    (left, right) => DEVICE_STATUS_ORDER[left.status] - DEVICE_STATUS_ORDER[right.status]
  )
}

function placeHub(devices: Map<string, HarnessDevice>, hub: HubHost): void {
  const hostname = hub.hostname?.trim()
  const local = `host:${hostname}:local`
  const connectionType = hub.container && !devices.has(local) ? 'docker' : 'local'
  const key = hostname ? `host:${hostname}:${connectionType}` : 'hub'
  const device = devices.get(key)
  if (device) {
    device.hub = hub
    return
  }
  devices.set(key, {
    key,
    hostname: hostname || 'Hub',
    connectionType,
    harnesses: [],
    forwards: [],
    status: 'online',
    hub,
  })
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
  if (!device.harnesses.some((harness) => harness.online)) {
    // The hub answered this panel, so its machine is up without any adapter.
    return device.hub ? 'online' : 'offline'
  }
  return device.resources ? 'online' : 'error'
}

/** Online device and adapter counts for the Devices heading chips. */
export function harnessDeviceCounts(
  harnesses: readonly PanelHarness[],
  devices: readonly HarnessDevice[]
): { devicesOnline: number; adaptersOnline: number } {
  return {
    devicesOnline: devices.filter((device) => device.status === 'online').length,
    adaptersOnline: harnesses.filter((item) => item.online && !item.forgottenAt).length,
  }
}
