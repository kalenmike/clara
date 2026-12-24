import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThreadMode } from '@clara/api-contract'
import { COMMON_MODES, carriedMode, modeOptionID, stagedModeFor } from './pending-mode'

const request = vi.hoisted(() => ({ value: {} as { mode?: 'plan' | 'act'; modeID?: string } }))
vi.mock('@/features/agents/default-mode', () => ({
  resolveDefaultModeRequest: () => request.value,
}))
afterEach(() => {
  request.value = {}
})

const act: ClaraThreadMode = { kind: 'act', label: 'Act', optionID: 'auto', planAvailable: true }

describe('carriedMode', () => {
  it('keeps Plan and Act, preferring the staged one', () => {
    expect(carriedMode(act, undefined, 'pi')).toEqual({ mode: 'act' })
    expect(carriedMode(act, { mode: 'plan', label: 'Plan' }, 'pi')).toEqual({ mode: 'plan' })
  })

  it('uses the target default for a custom mode or a harness that cannot plan', () => {
    request.value = { modeID: 'build' }
    const expected = { optionID: 'build' }
    expect(carriedMode(act, { optionID: 'acceptEdits' }, 'x')).toEqual(expected)
    expect(carriedMode({ ...act, planAvailable: false }, undefined, 'x')).toEqual(expected)
  })
})

describe('modeOptionID', () => {
  const options = [
    { id: 'plan', kind: 'plan' as const, label: 'Plan' },
    { id: 'auto', kind: 'act' as const, label: 'Act' },
    { id: 'default', kind: 'custom' as const, label: 'Default' },
  ]

  it('finds the harness option behind Plan, Act, or a custom mode', () => {
    expect(modeOptionID(options, { mode: 'act' })).toBe('auto')
    expect(modeOptionID(options, stagedModeFor(options[2]!))).toBe('default')
    expect(modeOptionID(options, undefined, act)).toBe('auto')
    expect(modeOptionID(COMMON_MODES, { mode: 'act' })).toBe('act')
  })
})
