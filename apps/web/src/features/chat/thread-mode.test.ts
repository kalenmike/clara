import { describe, expect, it } from 'vitest'
import type { ClaraThread, ClaraThreadMode } from '@clara/api-contract'
import {
  modeIsStaged,
  modeKind,
  modePillLabel,
  modePillTooltip,
  modeQuickTooltip,
  nextMode,
  threadModeOf,
} from './thread-mode'

function thread(mode?: ClaraThreadMode, agent?: string): ClaraThread {
  return {
    id: 'thread-1',
    harnessProjectID: 'project',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/repo' },
    ...(mode ? { mode } : {}),
    ...(agent ? { agent } : {}),
  }
}

const act: ClaraThreadMode = {
  kind: 'act',
  label: 'Act',
  optionID: 'build',
  planAvailable: true,
}
const plan: ClaraThreadMode = {
  kind: 'plan',
  label: 'Plan',
  optionID: 'plan',
  planAvailable: true,
}

describe('thread mode', () => {
  it('falls back to the OpenCode agent when an older adapter omits mode', () => {
    expect(threadModeOf(thread(undefined, 'plan')).kind).toBe('plan')
    expect(threadModeOf(thread(undefined, 'build')).kind).toBe('act')
  })

  it('toggles between Plan and Act from any mode', () => {
    expect(nextMode(plan)).toBe('act')
    expect(nextMode(act)).toBe('plan')
    expect(nextMode({ ...act, kind: 'custom', label: 'Auto' })).toBe('plan')
  })

  it('keeps Tab out of the immediate status-line tooltip', () => {
    expect(modeQuickTooltip(act)).toContain('Click to switch to Plan now')
    expect(modeQuickTooltip(act)).not.toContain('Tab')
  })

  it('describes Tab as a composer-only staged action', () => {
    expect(modePillTooltip(act, false)).toContain('Tab in the composer')
    expect(modePillTooltip(act, true)).toContain('waiting for your next send')
  })

  it('explains when Plan is unavailable on both surfaces', () => {
    expect(modeQuickTooltip({ ...act, planAvailable: false })).toContain(
      'does not support Plan mode'
    )
    expect(modePillTooltip({ ...act, planAvailable: false }, false)).toContain(
      'does not support Plan mode'
    )
  })

  it('shows the staged custom label and icon family', () => {
    expect(modePillLabel(act, { optionID: 'auto', label: 'Auto' })).toBe('Auto')
    expect(modePillLabel(act, { mode: 'plan', label: 'Plan' })).toBe('Plan')
    expect(modeKind(act, { optionID: 'auto' })).toBe('custom')
    expect(modeIsStaged(act, { mode: 'plan' })).toBe(true)
    expect(modeIsStaged(act, { mode: 'act' })).toBe(false)
  })
})
