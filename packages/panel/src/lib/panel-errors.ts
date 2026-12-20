import { ClaraApiError } from '@clara/api-client'

export const PANEL_UNAVAILABLE_MESSAGE = 'Hub panel is turned off or unavailable.'

function errorStatus(cause: unknown): number | undefined {
  return cause instanceof ClaraApiError ? cause.status : undefined
}

function errorCode(cause: unknown): string | undefined {
  return cause instanceof ClaraApiError ? cause.code : undefined
}

export function isPanelUnauthorized(cause: unknown): boolean {
  return errorStatus(cause) === 401
}

export function isPanelUnavailable(cause: unknown): boolean {
  return errorStatus(cause) === 503 && errorCode(cause) === 'panel_unavailable'
}

export function panelErrorMessage(cause: unknown): string {
  if (isPanelUnavailable(cause)) return PANEL_UNAVAILABLE_MESSAGE
  return cause instanceof Error ? cause.message : String(cause)
}
