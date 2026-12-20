import { describe, expect, it } from 'vitest'
import { ClaraApiError } from '@clara/api-client'
import { hostActionFailure, isHostActionsUnavailable } from './host-actions.ts'

describe('host action failures', () => {
  it('preserves hub error codes and status', () => {
    const error = new ClaraApiError(503, 'host_actions_unavailable', 'Unavailable')
    expect(hostActionFailure(error)).toEqual({
      message: 'Unavailable',
      code: 'host_actions_unavailable',
      status: 503,
    })
  })

  it('treats unavailable, command-missing, and unsupported failures as CLI hints', () => {
    expect(
      isHostActionsUnavailable(
        new ClaraApiError(503, 'host_actions_unavailable', 'Host actions unavailable')
      )
    ).toBe(true)
    expect(
      isHostActionsUnavailable(
        new ClaraApiError(503, 'host_command_unavailable', 'The clara command is not available')
      )
    ).toBe(true)
    expect(isHostActionsUnavailable(new ClaraApiError(404, 'http_error', 'Not found'))).toBe(true)
    expect(isHostActionsUnavailable(new ClaraApiError(400, 'invalid_body', 'Invalid'))).toBe(false)
    expect(isHostActionsUnavailable(new Error('boom'))).toBe(false)
  })

  it('normalizes plain error shapes', () => {
    expect(
      hostActionFailure({ status: 502, code: 'host_action_failed', message: 'failed' })
    ).toEqual({ status: 502, code: 'host_action_failed', message: 'failed' })
    expect(hostActionFailure('plain')).toEqual({ message: 'plain' })
  })
})
