import { describe, expect, it } from 'vitest'
import { actPermissionMode, modeOptionsFor, permissionModeFor, threadModeFor } from '../src/mode.ts'

describe('Claude thread modes', () => {
  it('runs Act in auto mode unless a write mode is configured', () => {
    expect(actPermissionMode({})).toBe('auto')
    expect(actPermissionMode({ permissionMode: 'plan' })).toBe('auto')
    expect(actPermissionMode({ permissionMode: 'acceptEdits' })).toBe('acceptEdits')
  })

  it('offers Plan, Act, and the custom permission modes', () => {
    const options = modeOptionsFor({})
    expect(options.slice(0, 2)).toEqual([
      { id: 'plan', label: 'Plan', kind: 'plan' },
      { id: 'auto', label: 'Act', kind: 'act' },
    ])
    expect(options.map((option) => option.id)).toContain('default')
    expect(options.filter((option) => option.id === 'auto')).toHaveLength(1)
    expect(options.map((option) => option.id)).not.toContain('bypassPermissions')
  })

  it('gates bypass permissions on the install setting', () => {
    expect(
      modeOptionsFor({ allowDangerouslySkipPermissions: true }).map((option) => option.id)
    ).toContain('bypassPermissions')
  })

  it('reports the current mode from the stored permission mode', () => {
    expect(threadModeFor('plan', {}).kind).toBe('plan')
    expect(threadModeFor('auto', {}).kind).toBe('act')
    expect(threadModeFor('default', {}).label).toBe('Default')
    expect(threadModeFor(undefined, { permissionMode: 'plan' }).kind).toBe('plan')
    expect(threadModeFor('acceptEdits', {}).kind).toBe('custom')
  })

  it('falls back to Plan when a requested custom mode disappeared', () => {
    expect(permissionModeFor({ optionID: 'missing' }, {})).toBe('plan')
  })
})
