import { AdapterError } from '@clara/adapter-runtime'
import { ACP_NOT_FOUND, AcpError } from './acp/client.ts'

export { AdapterError }

export const SIGN_IN_MESSAGE =
  'Antigravity is not signed in on this machine. Run `agy login` there, then retry.'

/** Translate Antigravity process and protocol failures into the adapter's wire shape. */
export function toAntigravityError(cause: unknown): AdapterError {
  if (cause instanceof AdapterError) return cause
  const message = cause instanceof Error ? cause.message : String(cause)
  if (cause instanceof AcpError) {
    if (cause.authRequired) return new AdapterError(502, 'harness_auth', SIGN_IN_MESSAGE)
    if (cause.code === ACP_NOT_FOUND) {
      return new AdapterError(404, 'ThreadNotFoundError', message)
    }
    if (cause.code === -32602) return new AdapterError(400, 'invalid_request', message)
    if (message.includes('did not answer')) return new AdapterError(504, 'timeout', message)
    if (message.includes('exited') || message.includes('is not running')) {
      return new AdapterError(502, 'harness_offline', message)
    }
  }
  if (message.includes('ENOENT')) return new AdapterError(502, 'harness_offline', message)
  return new AdapterError(502, 'upstream_error', message)
}
