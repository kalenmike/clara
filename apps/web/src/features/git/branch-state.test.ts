import { describe, expect, it } from 'vitest'
import type { ClaraVcsSummary } from '@clara/api-contract'
import { branchHeadLabel, branchState } from '@/features/git/branch-state'

function summary(overrides: Partial<ClaraVcsSummary> = {}): ClaraVcsSummary {
  return {
    provider: 'git',
    branch: { current: 'task/fix-login', default: 'main' },
    base: { name: 'main', ref: 'abc1234', source: 'default' },
    dirty: false,
    changedFiles: 0,
    ahead: 0,
    behind: 0,
    ...overrides,
  }
}

describe('branchState', () => {
  it('reports clean work without commits as landed in its base', () => {
    expect(branchState(summary())).toEqual({ kind: 'landed', label: 'In main' })
  })

  it('ignores commits the base has that the work does not', () => {
    expect(branchState(summary({ behind: 34 }))).toEqual({ kind: 'landed', label: 'In main' })
  })

  it('reports the base branch itself as clean, even without a reported base', () => {
    const branch = { current: 'main', default: 'main' }
    expect(branchState(summary({ branch }))).toEqual({ kind: 'landed', label: 'Clean' })
    expect(branchState(summary({ branch, base: null, ahead: null }))).toEqual({
      kind: 'landed',
      label: 'Clean',
    })
  })

  it('names uncommitted files and commits that are not in the base', () => {
    expect(branchState(summary({ dirty: true, changedFiles: 3, ahead: 2 }))).toEqual({
      kind: 'pending',
      label: '3 changed · 2 commits',
    })
    expect(branchState(summary({ ahead: 1 })).label).toBe('1 commit')
    expect(branchState(summary({ dirty: true, changedFiles: null })).label).toBe('Uncommitted')
  })

  it('stays pending when only one side is known', () => {
    expect(branchState(summary({ dirty: null, ahead: 1 })).kind).toBe('pending')
    expect(branchState(summary({ dirty: true, ahead: null })).kind).toBe('pending')
  })

  it('never claims landed work from missing data', () => {
    expect(branchState(summary({ dirty: null }))).toEqual({ kind: 'unknown' })
    expect(branchState(summary({ ahead: null }))).toEqual({ kind: 'unknown' })
  })
})

describe('branchHeadLabel', () => {
  it('names the branch or the detached commit', () => {
    expect(branchHeadLabel(summary())).toBe('task/fix-login')
    expect(branchHeadLabel(summary({ branch: { detached: 'abc1234' } }))).toBe('detached @abc1234')
    expect(branchHeadLabel(summary({ branch: {} }))).toBe('no branch')
  })
})
