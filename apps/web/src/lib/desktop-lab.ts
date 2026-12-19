import type { LabServiceStatus } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { isDesktop } from '@/lib/runtime'

/**
 * The lab is a desktop-only surface. Its server runs next to the engine, so the
 * browser reaches it through the hub bridge under `/v1/lab`, never through a
 * desktop sidecar or a loopback URL.
 */
export function labAvailable(): boolean {
  return isDesktop
}

/** True when the hub reports that the engine service is reachable. */
export function labEngineReachable(
  relayStatus: { agent?: { orchestration?: boolean } | null } | null | undefined
): boolean {
  return relayStatus?.agent?.orchestration === true
}

export type LabServiceAction = 'start' | 'restart'

export type LabServiceView =
  | { kind: 'loading' }
  | { kind: 'desktop-only' }
  | { kind: 'engine-off' }
  | { kind: 'ready' }
  | {
      kind: 'notice'
      title: string
      description: string
      detail?: string
      action?: { kind: LabServiceAction; label: string }
      command?: string
    }

const LAB_START_COMMAND = 'clara services lab start'
const LAB_RESTART_COMMAND = 'clara services lab restart'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function messageFromEnvelopeObject(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined
  const error = value.error
  if (isRecord(error) && typeof error.message === 'string') return error.message
  if (typeof error === 'string') return error
  if (typeof value.message === 'string') return value.message
  return undefined
}

function errorCandidate(cause: unknown): string | undefined {
  if (typeof cause === 'string') return cause
  if (cause instanceof Error) return cause.message
  if (!isRecord(cause)) return undefined
  const envelope = messageFromEnvelopeObject(cause)
  if (envelope !== undefined) return envelope
  return typeof cause.message === 'string' ? cause.message : undefined
}

/**
 * Turns a client, hub, or health error into one readable line. A raw JSON
 * `{ error: { message } }` envelope whose text was forwarded as a string is
 * unwrapped instead of being printed to the person.
 */
export function readableLabError(cause: unknown, fallback = 'Unknown error'): string {
  const raw = errorCandidate(cause)
  if (!raw) return fallback
  const trimmed = raw.trim()
  if (!trimmed) return fallback
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      const message = messageFromEnvelopeObject(parsed)?.trim()
      return message || fallback
    } catch {
      return fallback
    }
  }
  return trimmed
}

function noticeFor(
  status: LabServiceStatus,
  actionKind: LabServiceAction,
  title: string,
  description: string,
  detail?: string
): LabServiceView {
  if (status.controllable) {
    return {
      kind: 'notice',
      title,
      description,
      ...(detail ? { detail } : {}),
      action: {
        kind: actionKind,
        label: actionKind === 'start' ? 'Start Lab' : 'Restart Lab',
      },
    }
  }
  return {
    kind: 'notice',
    title,
    description,
    ...(detail ? { detail } : {}),
    command: actionKind === 'start' ? LAB_START_COMMAND : LAB_RESTART_COMMAND,
  }
}

function runningErrorMessage(status: LabServiceStatus): string | undefined {
  if (status.state !== 'running') return undefined
  if (status.error) return readableLabError(status.error, 'Clara Lab reported an error.')
  if (status.health?.lastError) {
    return readableLabError(status.health.lastError, 'Clara Lab reported an error.')
  }
  if (status.health?.connected === false) return 'Clara Lab is not connected to the engine.'
  if (status.health?.tokenPresent === false) return 'Clara Lab is missing its engine token.'
  return undefined
}

/**
 * Resolves what `/lab` should show from the connection and lab service status.
 * Engine-off wins over the service record so the route never shows a stale lab
 * error while the engine is down.
 */
export function labServiceView({
  desktop,
  engineReachable,
  status,
}: {
  desktop: boolean
  engineReachable: boolean
  status: LabServiceStatus | null
}): LabServiceView {
  if (!desktop) return { kind: 'desktop-only' }
  if (!engineReachable) return { kind: 'engine-off' }
  if (!status) return { kind: 'loading' }

  if (status.state === 'running') {
    const error = runningErrorMessage(status)
    if (!error) return { kind: 'ready' }
    return noticeFor(status, 'restart', 'Clara Lab is running, but it needs attention', error)
  }

  if (status.state === 'stopped') {
    return noticeFor(
      status,
      'start',
      'Clara Lab is stopped',
      'Clara Lab must be started before it can be used.',
      status.error ? readableLabError(status.error) : undefined
    )
  }

  if (status.state === 'disabled') {
    return {
      kind: 'notice',
      title: 'Clara Lab is disabled',
      description:
        'The hub service has its Clara Lab bridge turned off. Set CLARA_LAB_URL on the hub service and restart it to enable Clara Lab.',
      ...(status.error ? { detail: readableLabError(status.error) } : {}),
    }
  }

  if (status.state === 'unreachable') {
    return {
      kind: 'notice',
      title: 'Clara Lab cannot be reached',
      description: status.error
        ? `The configured Clara Lab service cannot be reached: ${readableLabError(status.error)}`
        : 'The configured Clara Lab service cannot be reached.',
      command: LAB_START_COMMAND,
    }
  }

  if (status.state === 'unauthorized') {
    return noticeFor(
      status,
      'restart',
      'Clara Lab is not authorized',
      status.error ? readableLabError(status.error) : 'The hub rejected the Clara Lab credentials.'
    )
  }

  return noticeFor(
    status,
    'restart',
    'Clara Lab hit an error',
    status.error ? readableLabError(status.error) : 'The hub could not check the Clara Lab service.'
  )
}

/** Runs the service action and returns the updated service status. */
export async function runLabServiceAction(
  client: Pick<ClaraClient, 'lab'>,
  action: LabServiceAction
): Promise<LabServiceStatus> {
  return action === 'start' ? client.lab.startService() : client.lab.restartService()
}
