import type {
  PanelRegistryCatalog,
  PanelRegistrySource,
  PanelRegistrySourceInput,
  PanelRegistrySourceStatus,
  PanelRegistrySources,
} from '@clara/shared-types'
import { getPanelHubClient } from './hub-api.ts'

/** The hosted source the hub seeds and always keeps enabled. */
export const OFFICIAL_REGISTRY_SOURCE_ID = 'official'

const SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/

export type RegistrySourceDraft = {
  id: string
  url: string
  priority: string
  trusted: boolean
  enabled: boolean
}

export type RegistrySourceDraftErrors = Partial<Record<keyof RegistrySourceDraft, string>>

export type RegistrySourceDraftResult =
  { ok: true; value: PanelRegistrySourceInput } | { ok: false; errors: RegistrySourceDraftErrors }

/** Official is managed by the hub; only its priority and trust may change. */
export function isOfficialRegistrySource(id: string): boolean {
  return id === OFFICIAL_REGISTRY_SOURCE_ID
}

export function canRemoveRegistrySource(source: Pick<PanelRegistrySource, 'id'>): boolean {
  return !isOfficialRegistrySource(source.id)
}

export function canDisableRegistrySource(source: Pick<PanelRegistrySource, 'id'>): boolean {
  return !isOfficialRegistrySource(source.id)
}

export async function fetchRegistrySources(
  options: { refresh?: boolean; signal?: AbortSignal } = {}
): Promise<PanelRegistrySources> {
  return getPanelHubClient().registry.sources(
    options.refresh ? { refresh: true } : {},
    options.signal ? { signal: options.signal } : {}
  )
}

export async function fetchRegistryCatalog(
  options: { refresh?: boolean; signal?: AbortSignal } = {}
): Promise<PanelRegistryCatalog> {
  return getPanelHubClient().registry.catalog(
    options.refresh ? { refresh: true } : {},
    options.signal ? { signal: options.signal } : {}
  )
}

export async function addRegistrySource(
  input: PanelRegistrySourceInput
): Promise<PanelRegistrySources> {
  return getPanelHubClient().registry.add(input)
}

export async function updateRegistrySource(
  id: string,
  input: Partial<Omit<PanelRegistrySourceInput, 'id'>>
): Promise<PanelRegistrySources> {
  return getPanelHubClient().registry.update({ id, ...input })
}

export async function checkRegistrySource(id: string): Promise<PanelRegistrySource> {
  const result = await getPanelHubClient().registry.check({ id })
  return result.source
}

export async function deleteRegistrySource(id: string): Promise<PanelRegistrySources> {
  return getPanelHubClient().registry.remove({ id })
}

export function registrySourceDraft(source?: PanelRegistrySource): RegistrySourceDraft {
  return {
    id: source?.id ?? '',
    url: source?.url ?? '',
    priority: String(source?.priority ?? 100),
    trusted: source?.trusted ?? false,
    enabled: source?.enabled ?? true,
  }
}

/** Validate the panel form before the hub sees it. */
export function validateRegistrySourceDraft(
  draft: RegistrySourceDraft,
  options: { requireId?: boolean } = {}
): RegistrySourceDraftResult {
  const errors: RegistrySourceDraftErrors = {}
  const id = draft.id.trim()
  const url = draft.url.trim()

  if (options.requireId !== false) {
    if (!id) errors.id = 'Enter a source id.'
    else if (!SOURCE_ID_PATTERN.test(id)) {
      errors.id = 'Use 1-32 lowercase letters, numbers, or dashes.'
    }
  }

  if (!url) errors.url = 'Enter the registry URL.'
  else if (!isHttpUrl(url)) errors.url = 'Use an http:// or https:// URL.'

  const priorityText = draft.priority.trim()
  let priority = 100
  if (!priorityText) {
    errors.priority = 'Enter a priority.'
  } else if (!/^-?\d+$/.test(priorityText)) {
    errors.priority = 'Priority must be a whole number.'
  } else {
    priority = Number(priorityText)
    if (!Number.isSafeInteger(priority)) errors.priority = 'Priority must be a whole number.'
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return {
    ok: true,
    value: {
      id,
      url,
      priority,
      trusted: draft.trusted,
      enabled: draft.enabled,
    },
  }
}

export function registrySourceStatusLabel(status: PanelRegistrySourceStatus): string {
  switch (status) {
    case 'ok':
      return 'Ready'
    case 'unreachable':
      return 'Unreachable'
    case 'invalid':
      return 'Invalid'
    case 'unsigned':
      return 'Unsigned'
    case 'stale':
      return 'Cached'
    case 'disabled':
      return 'Disabled'
    case 'unchecked':
      return 'Not checked'
  }
}

export function registrySourceStatusTone(
  status: PanelRegistrySourceStatus
): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'ok':
      return 'success'
    case 'stale':
      return 'warning'
    case 'unreachable':
    case 'invalid':
    case 'unsigned':
      return 'danger'
    case 'disabled':
    case 'unchecked':
      return 'neutral'
  }
}

type RegistrySourceBadge = { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }

/** Only what makes a source unusual; a healthy trusted source has no badge. */
export function registrySourceBadges(
  source: Pick<PanelRegistrySource, 'enabled' | 'signed' | 'stale' | 'status' | 'trusted'>
): RegistrySourceBadge[] {
  const badges: RegistrySourceBadge[] = []
  const add = (label: string, tone: RegistrySourceBadge['tone']) => {
    if (!badges.some((badge) => badge.label === label)) badges.push({ label, tone })
  }
  if (source.status !== 'ok') {
    add(registrySourceStatusLabel(source.status), registrySourceStatusTone(source.status))
  }
  if (!source.enabled) add('Disabled', 'neutral')
  if (!source.trusted) add('Untrusted', 'warning')
  if (source.signed === false) add('Unsigned', 'danger')
  if (source.stale) add('Cached', 'warning')
  return badges
}

/** Replace one source in a loaded list without re-reading the whole catalog. */
export function replaceRegistrySource(
  sources: PanelRegistrySources | undefined,
  source: PanelRegistrySource
): PanelRegistrySources | undefined {
  if (!sources) return undefined
  return {
    ...sources,
    sources: sources.sources.map((entry) => (entry.id === source.id ? source : entry)),
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}
