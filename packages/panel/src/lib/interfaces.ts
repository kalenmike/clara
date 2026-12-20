import type {
  ClaraInterfaceAction,
  ClaraInterfaceKind,
  ClaraInterfaceMutationRequest,
  ClaraInterfaceMutationResponse,
  ClaraInterfaceStatus,
  ClaraInterfacesResponse,
} from '@clara/api-contract'
import { getPanelHubClient } from './hub-api.ts'

export const INTERFACE_KINDS: readonly ClaraInterfaceKind[] = ['desktop', 'tui']

export type InterfaceOptionDraft = {
  registryId: string
  baseUrl: string
  version: string
  target: string
  binDir: string
  optional: boolean
  purge: boolean
}

export function emptyInterfaceDraft(): InterfaceOptionDraft {
  return {
    registryId: '',
    baseUrl: '',
    version: '',
    target: '',
    binDir: '',
    optional: false,
    purge: false,
  }
}

export function interfaceKindLabel(kind: ClaraInterfaceKind): string {
  return kind === 'desktop' ? 'Desktop' : 'TUI'
}

export function interfaceKindTitle(kind: ClaraInterfaceKind): string {
  return kind === 'desktop' ? 'Clara Desktop' : 'Clara Terminal (TUI)'
}

export function interfaceKindDescription(kind: ClaraInterfaceKind): string {
  return kind === 'desktop'
    ? 'Native desktop application installed on the hub machine'
    : 'Terminal client installed on the hub machine'
}

export function interfaceActionLabel(action: ClaraInterfaceAction): string {
  switch (action) {
    case 'install':
      return 'Install'
    case 'upgrade':
      return 'Upgrade'
    case 'uninstall':
      return 'Uninstall'
  }
}

export function interfaceActionPastLabel(action: ClaraInterfaceAction): string {
  switch (action) {
    case 'install':
      return 'Installed'
    case 'upgrade':
      return 'Upgraded'
    case 'uninstall':
      return 'Uninstalled'
  }
}

export function interfaceActionPendingLabel(action: ClaraInterfaceAction): string {
  switch (action) {
    case 'install':
      return 'Installing…'
    case 'upgrade':
      return 'Upgrading…'
    case 'uninstall':
      return 'Uninstalling…'
  }
}

export function interfaceStatusFor(
  interfaces: readonly ClaraInterfaceStatus[] | undefined,
  kind: ClaraInterfaceKind
): ClaraInterfaceStatus {
  return interfaces?.find((entry) => entry.kind === kind) ?? { kind, installed: false }
}

export function interfaceProvenance(status: ClaraInterfaceStatus): string {
  if (!status.registryId && !status.registryUrl) return '—'
  return [status.registryId ?? 'unknown source', status.registryUrl].filter(Boolean).join(' · ')
}

export type InterfaceRequestResult =
  { ok: true; input: ClaraInterfaceMutationRequest } | { ok: false; error: string }

/** Validate and reduce the form to the request shape each action accepts. */
export function buildInterfaceRequest(
  action: ClaraInterfaceAction,
  draft: InterfaceOptionDraft
): InterfaceRequestResult {
  const registryId = clean(draft.registryId)
  const baseUrl = clean(draft.baseUrl)
  const version = clean(draft.version)
  const target = clean(draft.target)
  const binDir = clean(draft.binDir)

  if ((action === 'install' || action === 'upgrade') && registryId && baseUrl) {
    return { ok: false, error: '--registry and --base-url cannot be combined.' }
  }

  if (action === 'uninstall') {
    return { ok: true, input: draft.purge ? { purge: true } : {} }
  }

  if (action === 'upgrade') {
    return {
      ok: true,
      input: {
        ...(registryId ? { registryId } : {}),
        ...(baseUrl ? { baseUrl } : {}),
        ...(binDir ? { binDir } : {}),
      },
    }
  }

  return {
    ok: true,
    input: {
      ...(registryId ? { registryId } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      ...(version ? { version } : {}),
      ...(target ? { target } : {}),
      ...(binDir ? { binDir } : {}),
      ...(draft.optional ? { optional: true } : {}),
    },
  }
}

/** The exact CLI command the hub would run for this interface mutation. */
export function interfaceCliCommand(
  kind: ClaraInterfaceKind,
  action: ClaraInterfaceAction,
  input: ClaraInterfaceMutationRequest
): string {
  const args = ['clara', 'interfaces', kind, action]
  if (action === 'uninstall') {
    if (input.purge) args.push('--purge')
    return args.join(' ')
  }
  if (input.registryId) args.push('--registry', quoteArg(input.registryId))
  if (input.baseUrl) args.push('--base-url', quoteArg(input.baseUrl))
  if (action === 'install' && input.version) args.push('--version', quoteArg(input.version))
  if (action === 'install' && input.target) args.push('--target', quoteArg(input.target))
  if (input.binDir) args.push('--bin-dir', quoteArg(input.binDir))
  if (action === 'install' && input.optional) args.push('--optional')
  return args.join(' ')
}

export async function fetchInterfaces(
  options: { signal?: AbortSignal } = {}
): Promise<ClaraInterfacesResponse> {
  return getPanelHubClient().interfaces.list(
    options.signal ? { signal: options.signal } : undefined
  )
}

export async function mutateInterface(
  kind: ClaraInterfaceKind,
  action: ClaraInterfaceAction,
  input: ClaraInterfaceMutationRequest
): Promise<ClaraInterfaceMutationResponse> {
  return getPanelHubClient().interfaces.mutate({ kind, action, ...input })
}

function clean(value: string): string | undefined {
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function quoteArg(value: string): string {
  if (/^[A-Za-z0-9_./:@+-]+$/.test(value)) return value
  return `'${value.replaceAll("'", "'\\''")}'`
}
