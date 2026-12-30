import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  normalizeCollapsedProjectGroups,
  projectGroupKey,
  readCollapsedProjectGroups,
  saveCollapsedProjectGroups,
} from './collapsed-project-groups'

describe('projectGroupKey', () => {
  it('scopes the group to its space, section, and project', () => {
    expect(projectGroupKey('space_1', 'attention', 'project_a')).toBe('space_1:attention:project_a')
    expect(projectGroupKey(null, 'working', 'other')).toBe('no-space:working:other')
  })
})

describe('collapsed project group storage', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (name: string) => store.get(name) ?? null,
        setItem: (name: string, value: string) => {
          store.set(name, value)
        },
        removeItem: (name: string) => {
          store.delete(name)
        },
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps distinct non-empty keys from an array', () => {
    expect(normalizeCollapsedProjectGroups(['b', '', 'a', 'b', 3, null])).toEqual(['b', 'a'])
    expect(normalizeCollapsedProjectGroups('space:attention:project')).toEqual([])
  })

  it('reads an unknown or malformed value as no collapsed groups', () => {
    expect(readCollapsedProjectGroups()).toEqual([])

    store.set('clara.collapsedProjectGroups', 'not json')
    expect(readCollapsedProjectGroups()).toEqual([])

    store.set('clara.collapsedProjectGroups', '{"project":true}')
    expect(readCollapsedProjectGroups()).toEqual([])
  })

  it('reads keys saved under the earlier section names', () => {
    store.set(
      'clara.collapsedProjectGroups',
      JSON.stringify([
        'space:inbox:project_a',
        'no-space:outbox:other',
        'space:attention:project_a',
      ])
    )

    expect(readCollapsedProjectGroups()).toEqual([
      'space:attention:project_a',
      'no-space:working:other',
    ])
  })

  it('round-trips collapsed keys and removes the key when empty', () => {
    saveCollapsedProjectGroups(['space:attention:project_a', 'space:attention:other'])

    expect(readCollapsedProjectGroups()).toEqual([
      'space:attention:project_a',
      'space:attention:other',
    ])

    saveCollapsedProjectGroups([])
    expect(store.has('clara.collapsedProjectGroups')).toBe(false)
  })
})
