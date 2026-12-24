import { describe, expect, it } from 'vitest'
import { resolveLocalBase, type LocalBaseFacts } from '../src/local-base.ts'

const HASH = 'a'.repeat(40)
const created = (from: string, time = 100) =>
  `${HASH}\ttask@{${time}}\tbranch: Created from ${from}`
const moved = (from: string, to: string, time: number, hash = HASH) =>
  `${hash}\tHEAD@{${time}}\tcheckout: moving from ${from} to ${to}`

function resolve(facts: Partial<LocalBaseFacts>) {
  return resolveLocalBase({
    current: 'task',
    defaultBranch: 'main',
    localBranches: ['feature', 'main', 'task'],
    created: created('HEAD'),
    switches: '',
    primarySwitches: '',
    ...facts,
  })?.name
}

describe('resolveLocalBase', () => {
  it('uses the local branch named at creation, including a remote copy of it', () => {
    expect(resolve({ created: created('feature') })).toBe('feature')
    expect(resolve({ created: created('origin/feature') })).toBe('feature')
    expect(resolve({ created: created('refs/remotes/origin/feature') })).toBe('feature')
  })

  it('uses the branch the checkout switched from', () => {
    expect(resolve({ switches: moved('feature', 'task', 100) })).toBe('feature')
  })

  it('uses the primary branch at creation, not a later one', () => {
    const later = moved('feature', 'main', 200)
    expect(resolve({ primarySwitches: [later, moved('main', 'feature', 50)].join('\n') })).toBe(
      'feature'
    )
    expect(resolve({ primarySwitches: later })).toBe('feature')
  })

  it('uses the current primary branch when it never switched', () => {
    expect(resolve({ primaryBranch: 'feature' })).toBe('feature')
  })

  it('falls back to the local default branch', () => {
    expect(resolve({ created: '' })).toBe('main')
    expect(resolve({ created: created('deleted') })).toBe('main')
    expect(resolve({ created: created('origin/task') })).toBe('main')
    expect(resolve({ current: undefined })).toBe('main')
    expect(resolve({ current: 'main', switches: moved('feature', 'main', 100) })).toBe('main')
  })

  it('reports nothing without a local base branch', () => {
    expect(resolve({ localBranches: ['task'] })).toBeUndefined()
  })
})
