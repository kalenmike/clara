import type {
  PanelSshLinkInput,
  PanelSshLinkList,
  PanelSshLinkLogsResponse,
  PanelSshLinkResponse,
  PanelSshLinkUpdate,
} from '@clara/shared-types'

export type PanelSshLinkLogQuery = {
  source?: 'link' | 'adapter'
  harnessId?: string
  limit?: number
}

/** The SSH host link surface exposed to protocol clients and tests. */
export type PanelSshLinkControl = {
  list: () => PanelSshLinkList
  create: (input: PanelSshLinkInput) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  update: (
    id: string,
    update: PanelSshLinkUpdate
  ) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  remove: (id: string) => Promise<{ ok: true }> | { ok: true }
  open: (id: string) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  close: (id: string) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  refresh: (id: string) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  startAdapter: (
    id: string,
    harnessId: string
  ) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  stopAdapter: (
    id: string,
    harnessId: string
  ) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  logs: (
    id: string,
    query: PanelSshLinkLogQuery
  ) => Promise<PanelSshLinkLogsResponse> | PanelSshLinkLogsResponse
}

export type PanelControlFailure = {
  status: number
  code: string
  message: string
}

/** A control error the panel can return without turning it into a 500. */
export class PanelControlError extends Error implements PanelControlFailure {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'PanelControlError'
    this.status = status
    this.code = code
  }
}

export function readControlFailure(cause: unknown): PanelControlFailure | undefined {
  if (!cause || typeof cause !== 'object') return undefined
  const record = cause as { status?: unknown; code?: unknown; message?: unknown }
  if (
    typeof record.status !== 'number' ||
    !Number.isInteger(record.status) ||
    record.status < 400 ||
    record.status > 599 ||
    typeof record.code !== 'string' ||
    typeof record.message !== 'string'
  ) {
    return undefined
  }
  return { status: record.status, code: record.code, message: record.message }
}
