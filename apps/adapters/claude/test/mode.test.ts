import { describe, expect, it } from 'vitest'
import { actPermissionMode, modeOptionsFor, permissionModeFor, threadModeFor } from '../src/mode.ts'

describe('Claude thread modes', () => {
  it('marks the default write mode as Act', () => {
    expect(actPermissionMode({})).toBe('default')
    expect(actPermissionMode({ permissionMode: 'plan' })).toBe('default')
    expect(actPermissionMode({ permissionMode: 'acceptEdits' })).toBe('acceptEdits')
  })

  it('offers Plan, Act, and the custom permission modes', () => {
    const options = modeOptionsFor({})
    expect(options.slice(0, 2)).toEqual([
      { id: 'plan', label: 'Plan', kind: 'plan' },
      { id: 'default', label: 'Act', kind: 'act' },
    ])
    expect(options.map((option) => option.id)).toContain('auto')
    expect(options.map((option) => option.id)).not.toContain('bypassPermissions')
  })

  it('gates bypass permissions on the install setting', () => {
    expect(
      modeOptionsFor({ allowDangerouslySkipPermissions: true }).map((option) => option.id)
    ).toContain('bypassPermissions')
  })

  it('reports the current mode from the stored permission mode', () => {
    expect(threadModeFor('plan', {}).kind).toBe('plan')
    expect(threadModeFor('auto', {}).label).toBe('Auto')
    expect(threadModeFor(undefined, { permissionMode: 'plan' }).kind).toBe('plan')
    expect(threadModeFor('acceptEdits', {}).kind).toBe('custom')
  })

  it('falls back to Plan when a requested custom mode disappeared', () => {
    expect(permissionModeFor({ optionID: 'missing' }, {})).toBe('plan')
  })
})
