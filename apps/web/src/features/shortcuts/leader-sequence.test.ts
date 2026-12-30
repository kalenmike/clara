import { describe, expect, it } from 'vitest'
import { LEADER_SHORTCUTS } from '@/features/shortcuts/catalog'
import {
  isLeaderShortcut,
  isModifierKey,
  startLeader,
  stepLeader,
} from '@/features/shortcuts/leader-sequence'
import type { LeaderNode } from '@/features/shortcuts/leader-tree'

function keyEvent(overrides: Partial<Parameters<typeof isLeaderShortcut>[0]>) {
  return {
    key: 'x',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    defaultPrevented: false,
    ...overrides,
  }
}

describe('leader shortcut matching', () => {
  it('matches the primary modifier plus Shift and X on every platform', () => {
    expect(isLeaderShortcut(keyEvent({ ctrlKey: true, shiftKey: true }))).toBe(true)
    expect(isLeaderShortcut(keyEvent({ metaKey: true, shiftKey: true }))).toBe(true)
    expect(isLeaderShortcut(keyEvent({ ctrlKey: true, shiftKey: true, key: 'X' }))).toBe(true)
  })

  it('leaves cut, alternate chords, composition, and handled events alone', () => {
    expect(isLeaderShortcut(keyEvent({ ctrlKey: true }))).toBe(false)
    expect(isLeaderShortcut(keyEvent({ metaKey: true }))).toBe(false)
    expect(isLeaderShortcut(keyEvent({ ctrlKey: true, shiftKey: true, altKey: true }))).toBe(false)
    expect(isLeaderShortcut(keyEvent({ ctrlKey: true, shiftKey: true, key: 'v' }))).toBe(false)
    expect(isLeaderShortcut(keyEvent({ ctrlKey: true, shiftKey: true, isComposing: true }))).toBe(
      false
    )
    expect(
      isLeaderShortcut(keyEvent({ ctrlKey: true, shiftKey: true, defaultPrevented: true }))
    ).toBe(false)
  })

  it('recognizes keys that only change the modifier state', () => {
    expect(isModifierKey('Shift')).toBe(true)
    expect(isModifierKey('Control')).toBe(true)
    expect(isModifierKey('Meta')).toBe(true)
    expect(isModifierKey('n')).toBe(false)
  })
})

describe('leader sequence', () => {
  it('runs every top-level catalogue key once', () => {
    const root = startLeader(LEADER_SHORTCUTS)

    expect(stepLeader(root, 'n')).toEqual({ kind: 'action', action: 'new-thread' })
    expect(stepLeader(root, 'N')).toEqual({ kind: 'action', action: 'new-thread' })
    expect(stepLeader(root, 'f')).toEqual({ kind: 'action', action: 'files' })
    expect(stepLeader(root, 't')).toEqual({ kind: 'action', action: 'theme' })
    expect(stepLeader(root, 'z')).toEqual({ kind: 'none' })
  })

  it('descends into a branch and shows only that level', () => {
    const tree: readonly LeaderNode[] = [
      {
        key: 'f',
        label: 'Files',
        children: [
          {
            key: 'g',
            label: 'Git',
            children: [{ key: 'd', label: 'Diff', action: 'git' }],
          },
          { key: 't', label: 'Tree', action: 'files' },
        ],
      },
      { key: 'n', label: 'New thread', action: 'new-thread' },
    ]

    const root = startLeader(tree)
    const first = stepLeader(root, 'f')
    expect(first.kind).toBe('level')
    if (first.kind !== 'level') return
    expect(first.state.path).toEqual(['f'])
    expect(first.state.items.map((item) => item.key)).toEqual(['g', 't'])

    const second = stepLeader(first.state, 'g')
    expect(second.kind).toBe('level')
    if (second.kind !== 'level') return
    expect(second.state.path).toEqual(['f', 'g'])
    expect(second.state.items.map((item) => item.key)).toEqual(['d'])

    expect(stepLeader(second.state, 'd')).toEqual({ kind: 'action', action: 'git' })
    expect(stepLeader(first.state, 't')).toEqual({ kind: 'action', action: 'files' })
    expect(stepLeader(first.state, 'z')).toEqual({ kind: 'none' })
  })
})
