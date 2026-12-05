import { describe, expect, it } from 'vitest'
import type { ClaraProject, ClaraProjectLocation, ClaraThread, ClaraSpace } from '@clara/sdk'
import {
  addSpaceID,
  normalizeSpaceIDs,
  pruneSpaceIDs,
  removeSpaceID,
  resolveLocation,
  resolveProject,
  resolveThreadID,
  resolveThreadLocation,
  startable,
} from './selection.ts'

function location(
  id: string,
  input: {
    linked?: boolean
    online?: boolean
    projectID?: string
    harnessID?: string
    directory?: string
  } = {}
): ClaraProjectLocation {
  return {
    id,
    projectID: input.projectID ?? 'project',
    harnessID: input.harnessID ?? 'harness-a',
    linked: input.linked ?? true,
    online: input.online ?? true,
    directory: input.directory ?? '/repo',
  } as ClaraProjectLocation
}

function project(
  id: string,
  input: { locations?: ClaraProjectLocation[]; defaultLocationID?: string } = {}
): ClaraProject {
  return {
    id,
    locations: input.locations ?? [],
    defaultLocationID: input.defaultLocationID,
  } as ClaraProject
}

function space(
  id: string,
  input: { projects?: ClaraProject[]; defaultProjectID?: string } = {}
): ClaraSpace {
  return {
    id,
    projects: input.projects ?? [],
    defaultProjectID: input.defaultProjectID,
  } as ClaraSpace
}

function thread(id: string, updated: number, input: { archived?: number; parentID?: string } = {}) {
  return {
    id,
    parentID: input.parentID,
    time: {
      created: updated,
      updated,
      ...(input.archived !== undefined ? { archived: input.archived } : {}),
    },
  } as ClaraThread
}

describe('normalizeSpaceIDs', () => {
  it('drops non-strings, empties, and repeats while preserving order', () => {
    expect(normalizeSpaceIDs(['a', 'a', 3, '', 'b', null, 'c'])).toEqual(['a', 'b', 'c'])
  })

  it('caps the selection at the limit', () => {
    expect(normalizeSpaceIDs(['a', 'b', 'c', 'd', 'e', 'f'])).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(normalizeSpaceIDs(['a', 'b', 'c'], 2)).toEqual(['a', 'b'])
  })

  it('returns an empty list for a non-array value', () => {
    expect(normalizeSpaceIDs('nope')).toEqual([])
    expect(normalizeSpaceIDs(undefined)).toEqual([])
  })
})

describe('addSpaceID and removeSpaceID', () => {
  it('appends a space and drops the oldest choice at the limit', () => {
    expect(addSpaceID(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
    expect(addSpaceID(['a', 'b', 'c', 'd', 'e'], 'f')).toEqual(['b', 'c', 'd', 'e', 'f'])
  })

  it('does not duplicate a selected space or add an empty id', () => {
    expect(addSpaceID(['a', 'b'], 'a')).toEqual(['a', 'b'])
    expect(addSpaceID(['a'], '')).toEqual(['a'])
  })

  it('removes a selected space and ignores a missing one', () => {
    expect(removeSpaceID(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
    expect(removeSpaceID(['a'], 'missing')).toEqual(['a'])
  })
})

describe('pruneSpaceIDs', () => {
  it('drops spaces that no longer exist', () => {
    expect(pruneSpaceIDs(['a', 'gone', 'b'], new Set(['a', 'b']), 'a')).toEqual(['a', 'b'])
  })

  it('always keeps the active space, evicting the oldest choice when full', () => {
    const next = pruneSpaceIDs(
      ['a', 'b', 'c', 'd', 'e'],
      new Set(['a', 'b', 'c', 'd', 'e', 'f']),
      'f'
    )

    expect(next).toEqual(['b', 'c', 'd', 'e', 'f'])
  })

  it('ignores an active space that is not available', () => {
    expect(pruneSpaceIDs(['a', 'b'], new Set(['a']), 'missing')).toEqual(['a'])
  })
})

describe('resolveProject', () => {
  it('prefers the requested project', () => {
    const first = project('first')
    const chosen = project('chosen')
    const target = space('s', { projects: [first, chosen], defaultProjectID: 'first' })

    expect(resolveProject(target, 'chosen')?.id).toBe('chosen')
  })

  it('falls back to the space default, then a startable project, then the first', () => {
    const offline = project('offline', { locations: [location('l', { online: false })] })
    const online = project('online', { locations: [location('l')] })
    const last = project('last')

    expect(
      resolveProject(space('s', { projects: [offline, online, last], defaultProjectID: 'last' }))
        ?.id
    ).toBe('last')
    expect(resolveProject(space('s', { projects: [offline, online] }))?.id).toBe('online')
    expect(resolveProject(space('s', { projects: [offline, last] }))?.id).toBe('offline')
  })

  it('returns undefined without a space or projects', () => {
    expect(resolveProject(undefined)).toBeUndefined()
    expect(resolveProject(space('empty'))).toBeUndefined()
  })
})

describe('resolveLocation', () => {
  it('prefers a requested linked location', () => {
    const first = location('first', { online: false })
    const chosen = location('chosen')
    const target = project('p', { locations: [first, chosen], defaultLocationID: 'first' })

    expect(resolveLocation(target, 'chosen')?.id).toBe('chosen')
  })

  it('falls back to the project default, then first online, then first linked', () => {
    const offline = location('offline', { online: false })
    const online = location('online')
    const unlinked = location('unlinked', { linked: false })

    expect(
      resolveLocation(project('p', { locations: [offline, online], defaultLocationID: 'offline' }))
        ?.id
    ).toBe('offline')
    expect(resolveLocation(project('p', { locations: [offline, online, unlinked] }))?.id).toBe(
      'online'
    )
    expect(resolveLocation(project('p', { locations: [offline, unlinked] }))?.id).toBe('offline')
  })

  it('ignores an unlinked requested location and returns undefined without linked ones', () => {
    const unlinked = location('unlinked', { linked: false })
    const target = project('p', { locations: [unlinked] })

    expect(resolveLocation(target, 'unlinked')).toBeUndefined()
    expect(resolveLocation(undefined)).toBeUndefined()
  })
})

describe('resolveThreadLocation', () => {
  function threadAt(input: { harnessID?: string; directory: string }): ClaraThread {
    return {
      id: 'thread',
      harnessID: input.harnessID ?? 'harness-a',
      projectID: 'project',
      location: { directory: input.directory },
    } as ClaraThread
  }

  it('keeps a worktree thread on its own harness instead of the remembered location', () => {
    const opencode = location('opencode', {
      harnessID: 'harness-opencode',
      directory: '/repo',
    })
    const claude = location('claude', {
      harnessID: 'harness-claude',
      directory: '/repo',
    })

    const found = resolveThreadLocation(
      project('p', { locations: [claude, opencode] }),
      threadAt({ harnessID: 'harness-opencode', directory: '/repo-worktree/task' })
    )

    expect(found?.id).toBe('opencode')
  })

  it('prefers an exact directory, then the first location on the thread harness', () => {
    const first = location('first', { directory: '/one' })
    const exact = location('exact', { directory: '/two' })

    expect(
      resolveThreadLocation(
        project('p', { locations: [first, exact] }),
        threadAt({ directory: '/two' })
      )?.id
    ).toBe('exact')
    expect(
      resolveThreadLocation(
        project('p', { locations: [first, exact] }),
        threadAt({ directory: '/other' })
      )?.id
    ).toBe('first')
  })

  it('returns undefined without a project and never crosses harnesses', () => {
    const claude = location('claude', { harnessID: 'harness-claude', directory: '/repo' })

    expect(resolveThreadLocation(undefined, threadAt({ directory: '/repo' }))).toBeUndefined()
    expect(
      resolveThreadLocation(project('p', { locations: [claude] }), threadAt({ directory: '/repo' }))
    ).toBeUndefined()
  })
})

describe('resolveThreadID', () => {
  it('honors a requested active thread', () => {
    expect(resolveThreadID([thread('a', 5), thread('b', 9)], 'a')).toBe('a')
  })

  it('falls back to the most recently updated primary thread', () => {
    const threads = [
      thread('newest', 30),
      thread('archived', 100, { archived: 100 }),
      thread('child', 90, { parentID: 'newest' }),
      thread('older', 10),
    ]

    expect(resolveThreadID(threads)).toBe('newest')
  })

  it('ignores a requested archived or delegated thread', () => {
    const threads = [
      thread('archived', 100, { archived: 100 }),
      thread('child', 90, { parentID: 'archived' }),
      thread('live', 20),
    ]

    expect(resolveThreadID(threads, 'archived')).toBe('live')
    expect(resolveThreadID(threads, 'child')).toBe('live')
    expect(resolveThreadID(threads, 'missing')).toBe('live')
  })

  it('returns undefined when nothing is eligible', () => {
    expect(resolveThreadID([])).toBeUndefined()
    expect(resolveThreadID([thread('archived', 5, { archived: 5 })])).toBeUndefined()
  })
})

describe('startable', () => {
  it('requires a linked online location', () => {
    expect(startable(location('a'))).toBe(true)
    expect(startable(location('a', { online: false }))).toBe(false)
    expect(startable(location('a', { linked: false }))).toBe(false)
    expect(startable(undefined)).toBe(false)
  })
})
