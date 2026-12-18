import type {
  PanelInstallHostInput,
  PanelSshLink,
  PanelSshLinkAdapterState,
  PanelSshLinkInput,
  PanelSshLinkList,
  PanelSshLinkLogSource,
  PanelSshLinkLogsResponse,
  PanelSshLinkResponse,
  PanelSshLinkState,
  PanelSshLinkUpdate,
} from '@clara/shared-types'
import { deletePanel, getPanel, patchPanel, postPanel } from './panel-api.ts'

/** The default remote port used for the reverse forward to an SSH host. */
export const SSH_LINK_DEFAULT_REMOTE_PORT = 8788

type SshLinkTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export type SshLinkDraft = {
  name: string
  alias: string
  hostname: string
  user: string
  port: string
  remotePort: string
}

export type SshLinkDraftErrors = Partial<Record<'target' | 'port' | 'remotePort', string>>

export type SshLinkDraftResult =
  { ok: true; value: PanelSshLinkInput } | { ok: false; errors: SshLinkDraftErrors }

const SSH_LINK_BASE_PATH = '/panel/api/v1/ssh-links'

export function sshLinkDraft(): SshLinkDraft {
  return {
    name: '',
    alias: '',
    hostname: '',
    user: '',
    port: '',
    remotePort: String(SSH_LINK_DEFAULT_REMOTE_PORT),
  }
}

/** Validate the SSH link form before the hub sees it. */
export function validateSshLinkDraft(draft: SshLinkDraft): SshLinkDraftResult {
  const errors: SshLinkDraftErrors = {}
  const name = draft.name.trim()
  const alias = draft.alias.trim()
  const hostname = draft.hostname.trim()
  const user = draft.user.trim()

  if (!alias && !hostname) {
    errors.target = 'Enter an SSH config alias or a hostname.'
  } else if (alias && hostname) {
    errors.target = 'Enter either an SSH config alias or a hostname, not both.'
  }

  const port = parsePort(draft.port, 'Port')
  if (draft.port.trim() && port.error) errors.port = port.error
  const remotePort = parsePort(draft.remotePort, 'Remote port')
  if (remotePort.error) errors.remotePort = remotePort.error

  if (Object.keys(errors).length > 0 || remotePort.value === undefined) {
    return { ok: false, errors }
  }

  return {
    ok: true,
    value: {
      ...(name ? { name } : {}),
      ...(alias ? { alias } : {}),
      ...(hostname ? { hostname } : {}),
      ...(user ? { user } : {}),
      ...(port.value !== undefined ? { port: port.value } : {}),
      remotePort: remotePort.value,
    },
  }
}

function parsePort(raw: string, label: string): { value?: number; error?: string } {
  const text = raw.trim()
  if (!text) return { error: `${label} must be between 1 and 65535.` }
  if (!/^\d+$/.test(text)) return { error: `${label} must be between 1 and 65535.` }
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < 1 || value > 65_535) {
    return { error: `${label} must be between 1 and 65535.` }
  }
  return { value }
}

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
  return link.state !== 'stopped' && !link.reachable
}

/** The installer target that runs on the same host as the selected SSH link. */
export function sshLinkInstallHost(
  link: Pick<PanelSshLink, 'alias' | 'hostname' | 'user' | 'port'>
): PanelInstallHostInput | undefined {
  if (link.alias) return { alias: link.alias }
  if (!link.hostname) return undefined
  return {
    hostname: link.hostname,
    ...(link.user ? { user: link.user } : {}),
    ...(link.port !== undefined ? { port: link.port } : {}),
  }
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

export async function createSshLink(input: PanelSshLinkInput): Promise<PanelSshLinkResponse> {
  return postPanel<PanelSshLinkResponse>(SSH_LINK_BASE_PATH, input)
}

export async function updateSshLink(
  id: string,
  input: PanelSshLinkUpdate
): Promise<PanelSshLinkResponse> {
  return patchPanel<PanelSshLinkResponse>(sshLinkPath(id), input)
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
