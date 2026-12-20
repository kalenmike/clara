import { ClaraApiError } from '@clara/api-client'

export type HostActionFailure = {
  message: string
  code?: string
  status?: number
}

const UNAVAILABLE_CODES = new Set([
  'host_actions_unavailable',
  'host_command_unavailable',
  'host_actions_unsupported',
  'host_action_unsupported',
  'unsupported',
  'not_implemented',
])

/** Normalize hub host-action failures without losing the error code. */
export function hostActionFailure(cause: unknown): HostActionFailure {
  if (cause instanceof ClaraApiError) {
    return { message: cause.message, code: cause.code, status: cause.status }
  }
  if (typeof cause === 'object' && cause !== null) {
    const value = cause as { message?: unknown; code?: unknown; status?: unknown }
    const message = value.message instanceof Error ? value.message.message : value.message
    return {
      message: typeof message === 'string' ? message : String(cause),
      ...(typeof value.code === 'string' ? { code: value.code } : {}),
      ...(typeof value.status === 'number' ? { status: value.status } : {}),
    }
  }
  return { message: cause instanceof Error ? cause.message : String(cause) }
}

/**
 * Whether the hub cannot run host actions itself. The panel then shows the
 * exact CLI command the operator can run on the hub host instead.
 */
export function isHostActionsUnavailable(cause: unknown): boolean {
  const failure = hostActionFailure(cause)
  if (failure.code && UNAVAILABLE_CODES.has(failure.code)) return true
  return (
    failure.status === 404 &&
    (failure.code === undefined || failure.code === 'http_error' || failure.code === 'not_found')
  )
}
