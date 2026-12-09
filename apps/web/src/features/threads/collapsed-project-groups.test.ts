import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  normalizeCollapsedProjectGroups,
  projectGroupKey,
  readCollapsedProjectGroups,
  saveCollapsedProjectGroups,
} from './collapsed-project-groups'

describe('projectGroupKey', () => {
  it('scopes the group to its space, section, and project', () => {
    expect(projectGroupKey('space_1', 'inbox', 'project_a')).toBe('space_1:inbox:project_a')
    expect(projectGroupKey(null, 'outbox', 'other')).toBe('no-space:outbox:other')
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
    expect(normalizeCollapsedProjectGroups('space:inbox:project')).toEqual([])
  })

  it('reads an unknown or malformed value as no collapsed groups', () => {
    expect(readCollapsedProjectGroups()).toEqual([])

    store.set('clara.collapsedProjectGroups', 'not json')
    expect(readCollapsedProjectGroups()).toEqual([])

    store.set('clara.collapsedProjectGroups', '{"project":true}')
    expect(readCollapsedProjectGroups()).toEqual([])
  })

  it('round-trips collapsed keys and removes the key when empty', () => {
    saveCollapsedProjectGroups(['space:inbox:project_a', 'space:inbox:other'])

    expect(readCollapsedProjectGroups()).toEqual(['space:inbox:project_a', 'space:inbox:other'])

    saveCollapsedProjectGroups([])
    expect(store.has('clara.collapsedProjectGroups')).toBe(false)
  })
})
