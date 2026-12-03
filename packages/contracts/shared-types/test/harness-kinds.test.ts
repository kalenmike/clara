import { describe, expect, it } from 'vitest'
import {
  HARNESS_KINDS,
  harnessKindLabel,
  harnessShortLabel,
  isHarnessKind,
} from '../src/harness-kinds.ts'

describe('harness kinds', () => {
  it('uses the fixed order the picker shows', () => {
    expect(HARNESS_KINDS.map((item) => item.kind)).toEqual(['opencode', 'claude', 'pi'])
  })

  it('labels known and unknown harness kinds', () => {
    expect(harnessKindLabel('claude')).toBe('Claude Code')
    expect(harnessKindLabel('custom')).toBe('custom')
    expect(harnessShortLabel('claude')).toBe('Claude')
    expect(harnessShortLabel(undefined)).toBe('')
  })

  it('recognizes only the shipped harness kinds', () => {
    expect(isHarnessKind('opencode')).toBe(true)
    expect(isHarnessKind('custom')).toBe(false)
    expect(isHarnessKind(undefined)).toBe(false)
  })
})
