import type {
  PanelSshLink,
  PanelSshLinkAdapterState,
  PanelSshLinkList,
  PanelSshLinkLogSource,
  PanelSshLinkLogsResponse,
  PanelSshLinkResponse,
  PanelSshLinkState,
} from '@clara/shared-types'
import { getPanelHubClient } from './hub-api.ts'

type SshLinkTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export function sshLinkTargetLabel(
  link: Pick<PanelSshLink, 'alias' | 'hostname' | 'user' | 'port'>
): string {
  if (link.alias) return link.alias
  const host = link.hostname || 'unknown host'
  const user = link.user ? `${link.user}@` : ''
  const port = link.port !== undefined ? `:${link.port}` : ''
  return `${user}${host}${port}`
}

export function sshLinkStateLabel(state: PanelSshLinkState): string {
  switch (state) {
    case 'stopped':
      return 'Stopped'
    case 'connecting':
      return 'Connecting'
    case 'open':
      return 'Open'
    case 'running':
      return 'Running'
    case 'error':
      return 'Error'
  }
}

export function sshLinkStateTone(state: PanelSshLinkState): SshLinkTone {
  switch (state) {
    case 'stopped':
      return 'neutral'
    case 'connecting':
      return 'info'
    case 'open':
      return 'info'
    case 'running':
      return 'success'
    case 'error':
      return 'danger'
  }
}

export function sshLinkAdapterStateLabel(state: PanelSshLinkAdapterState): string {
  switch (state) {
    case 'stopped':
      return 'Stopped'
    case 'starting':
      return 'Starting'
    case 'running':
      return 'Running'
    case 'stopping':
      return 'Stopping'
    case 'error':
      return 'Error'
  }
}

export function sshLinkAdapterStateTone(state: PanelSshLinkAdapterState): SshLinkTone {
  switch (state) {
    case 'stopped':
      return 'neutral'
    case 'starting':
      return 'info'
    case 'running':
      return 'success'
    case 'stopping':
      return 'warning'
    case 'error':
      return 'danger'
  }
}

/** A link that should be carrying traffic but does not reach its SSH host. */
export function sshLinkUnreachable(link: Pick<PanelSshLink, 'state' | 'reachable'>): boolean {
  return link.state !== 'stopped' && link.state !== 'connecting' && !link.reachable
}

export function replaceSshLink(links: PanelSshLink[], link: PanelSshLink): PanelSshLink[] {
  return links.map((entry) => (entry.id === link.id ? link : entry))
}

export function removeSshLink(links: PanelSshLink[], id: string): PanelSshLink[] {
  return links.filter((entry) => entry.id !== id)
}

export async function fetchSshLinks(
  options: { signal?: AbortSignal } = {}
): Promise<PanelSshLinkList> {
  return getPanelHubClient().sshLinks.list(options.signal ? { signal: options.signal } : undefined)
}

export async function deleteSshLink(id: string): Promise<void> {
  await getPanelHubClient().sshLinks.remove({ id })
}

export async function openSshLink(id: string): Promise<PanelSshLinkResponse> {
  return getPanelHubClient().sshLinks.open({ id })
}

export async function closeSshLink(id: string): Promise<PanelSshLinkResponse> {
  return getPanelHubClient().sshLinks.close({ id })
}

export async function refreshSshLink(id: string): Promise<PanelSshLinkResponse> {
  return getPanelHubClient().sshLinks.refresh({ id })
}

export async function startSshLinkAdapter(
  id: string,
  harnessId: string
): Promise<PanelSshLinkResponse> {
  return getPanelHubClient().sshLinks.startAdapter({ id, harnessId })
}

export async function stopSshLinkAdapter(
  id: string,
  harnessId: string
): Promise<PanelSshLinkResponse> {
  return getPanelHubClient().sshLinks.stopAdapter({ id, harnessId })
}

export async function fetchSshLinkLogs(
  id: string,
  options: {
    source?: PanelSshLinkLogSource
    harnessId?: string
    limit?: number
    signal?: AbortSignal
  } = {}
): Promise<PanelSshLinkLogsResponse> {
  const input = {
    id,
    ...(options.source ? { source: options.source } : {}),
    ...(options.harnessId ? { harnessId: options.harnessId } : {}),
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
  }
  return getPanelHubClient().sshLinks.logs(
    input,
    options.signal ? { signal: options.signal } : undefined
  )
}
