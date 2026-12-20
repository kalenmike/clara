import { describe, expect, it } from 'vitest'
import { ClaraApiError } from '@clara/api-client'
import {
  isPanelUnauthorized,
  isPanelUnavailable,
  PANEL_UNAVAILABLE_MESSAGE,
  panelErrorMessage,
} from './panel-errors.ts'

describe('panel hub API error helpers', () => {
  it('detects unauthorized panel sessions', () => {
    expect(isPanelUnauthorized(new ClaraApiError(401, 'unauthorized', 'sign in'))).toBe(true)
    expect(isPanelUnauthorized(new Error('other'))).toBe(false)
  })

  it('explains a turned-off panel for the panel_unavailable code only', () => {
    const unavailable = new ClaraApiError(503, 'panel_unavailable', 'backend down')
    expect(isPanelUnavailable(unavailable)).toBe(true)
    expect(panelErrorMessage(unavailable)).toBe(PANEL_UNAVAILABLE_MESSAGE)

    const other = new ClaraApiError(503, 'setup_required', 'Create the owner account')
    expect(isPanelUnavailable(other)).toBe(false)
    expect(panelErrorMessage(other)).toBe('Create the owner account')
  })

  it('uses the error message for ordinary failures', () => {
    expect(panelErrorMessage(new Error('boom'))).toBe('boom')
    expect(panelErrorMessage('plain')).toBe('plain')
  })
})
