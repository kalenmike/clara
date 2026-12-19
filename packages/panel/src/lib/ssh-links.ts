import type {
  PanelSshLink,
  PanelSshLinkAdapterState,
  PanelSshLinkList,
  PanelSshLinkLogSource,
  PanelSshLinkLogsResponse,
  PanelSshLinkResponse,
  PanelSshLinkState,
} from '@clara/shared-types'
import { deletePanel, getPanel, postPanel } from './panel-api.ts'

type SshLinkTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

const SSH_LINK_BASE_PATH = '/panel/api/v1/ssh-links'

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
  return getPanel<PanelSshLinkList>(
    SSH_LINK_BASE_PATH,
    options.signal ? { signal: options.signal } : {}
  )
}

export async function deleteSshLink(id: string): Promise<void> {
  await deletePanel(sshLinkPath(id))
}

export async function openSshLink(id: string): Promise<PanelSshLinkResponse> {
  return postPanel<PanelSshLinkResponse>(`${sshLinkPath(id)}/open`, {})
}

export async function closeSshLink(id: string): Promise<PanelSshLinkResponse> {
  return postPanel<PanelSshLinkResponse>(`${sshLinkPath(id)}/close`, {})
}

export async function refreshSshLink(id: string): Promise<PanelSshLinkResponse> {
  return postPanel<PanelSshLinkResponse>(`${sshLinkPath(id)}/refresh`, {})
}

export async function startSshLinkAdapter(
  id: string,
  harnessId: string
): Promise<PanelSshLinkResponse> {
  return postPanel<PanelSshLinkResponse>(
    `${sshLinkPath(id)}/adapters/${encodeURIComponent(harnessId)}/start`,
    {}
  )
}

export async function stopSshLinkAdapter(
  id: string,
  harnessId: string
): Promise<PanelSshLinkResponse> {
  return postPanel<PanelSshLinkResponse>(
    `${sshLinkPath(id)}/adapters/${encodeURIComponent(harnessId)}/stop`,
    {}
  )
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
  const params = new URLSearchParams()
  if (options.source) params.set('source', options.source)
  if (options.harnessId) params.set('harnessId', options.harnessId)
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  const query = params.toString()
  const path = `${sshLinkPath(id)}/logs${query ? `?${query}` : ''}`
  return getPanel<PanelSshLinkLogsResponse>(path, options.signal ? { signal: options.signal } : {})
}

function sshLinkPath(id: string): string {
  return `${SSH_LINK_BASE_PATH}/${encodeURIComponent(id)}`
}
