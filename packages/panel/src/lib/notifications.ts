import { harnessHostSummary, harnessKindLabel, type PanelSnapshot } from '@clara/shared-types'
import { buildHealth, needsAttention, type HealthItem } from './health.ts'
import type { PanelTab } from './tabs.ts'

export type NotificationTone = 'error' | 'warning'

/**
 * One current hub problem. Notifications are derived from each live snapshot
 * rather than stored, so resolving the underlying issue clears the entry.
 */
export type PanelNotification = {
  id: string
  tone: NotificationTone
  title: string
  detail?: string
  /** The panel view that owns the fix. */
  target: PanelTab
  action: string
}

const ACTION_BY_TAB: Record<PanelTab, string> = {
  overview: 'Open overview',
  notifications: 'Open notifications',
  harness: 'Open harness',
  threads: 'Open threads',
  store: 'Open store',
  connections: 'Open network',
  clients: 'Open clients',
  traffic: 'Open traffic',
  activity: 'Open activity',
  settings: 'Open settings',
}

function actionFor(tab: PanelTab): string {
  return ACTION_BY_TAB[tab]
}

function healthTitle(item: HealthItem): string {
  return `${item.label}: ${item.status}`
}

/**
 * Builds the notification list from the snapshot the panel already reads. A
 * snapshot error is passed in because the last good snapshot stays on screen
 * while the refresh fails.
 */
export function buildNotifications(
  snapshot: PanelSnapshot | undefined,
  error?: string
): PanelNotification[] {
  const items: PanelNotification[] = []

  if (error) {
    items.push({
      id: 'snapshot-error',
      tone: 'error',
      title: 'Live hub status is unavailable',
      detail: error,
      target: 'overview',
      action: actionFor('overview'),
    })
  }

  if (!snapshot) return items

  if (snapshot.controls.stopped) {
    items.push({
      id: 'connections-stopped',
      tone: 'warning',
      title: 'External connections are off',
      detail: 'Turn connections back on so paired clients and adapters can reach the hub.',
      target: 'overview',
      action: actionFor('overview'),
    })
  }

  for (const harness of snapshot.harnesses) {
    if (harness.forgottenAt || !harness.outdated) continue
    const protocol = harness.protocolVersion ?? 'unknown'
    items.push({
      id: `adapter-outdated:${harness.id}`,
      tone: 'warning',
      title: `${harness.label} adapter is outdated`,
      detail: `Adapter protocol ${protocol}; this hub requires ${harness.requiredProtocolVersion}. Update the adapter to reconnect.`,
      target: 'harness',
      action: actionFor('harness'),
    })
  }

  for (const harness of snapshot.harnesses) {
    if (harness.forgottenAt || !harness.online) continue
    if (harness.harnessReachable !== false) continue
    if (harness.notifyWhenOffline === false) continue
    const kindLabel = harnessKindLabel(harness.kind) || harness.label
    const host = harnessHostSummary(harness.host)
    const error = harness.harnessError?.trim()
    const label = harness.label.trim()
    items.push({
      id: `harness-unreachable:${harness.id}`,
      tone: 'warning',
      title:
        label && label !== kindLabel
          ? `${kindLabel} is unreachable on ${label}`
          : `${kindLabel} is unreachable`,
      detail: [
        `The adapter is connected to the hub, but ${kindLabel} did not answer its health check${host ? ` on ${host}` : ''}.`,
        error ? `The probe reported: ${error}.` : undefined,
        `Start ${kindLabel} on that machine and retry.`,
      ]
        .filter(Boolean)
        .join(' '),
      target: 'harness',
      action: actionFor('harness'),
    })
  }

  for (const item of buildHealth(snapshot)) {
    if (!needsAttention(item)) continue
    items.push({
      id: `health:${item.key}`,
      tone: item.tone === 'bad' ? 'error' : 'warning',
      title: healthTitle(item),
      detail: item.detail,
      target: item.tab,
      action: actionFor(item.tab),
    })
  }

  for (const entry of snapshot.storage) {
    if (entry.status !== 'error' && entry.status !== 'warn' && entry.status !== 'missing') continue
    items.push({
      id: `storage:${entry.key}`,
      tone: entry.status === 'error' ? 'error' : 'warning',
      title: `${entry.label} storage needs attention`,
      detail: entry.detail ?? entry.path,
      target: 'activity',
      action: actionFor('activity'),
    })
  }

  return items
}
