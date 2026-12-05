import { describe, expect, it } from 'vitest'
import { composerReturnPath, composerThreadTitle, routeComposerTarget } from './composer-thread'

const A = { threadID: 'thread-a', spaceID: 'project-1' }

describe('routeComposerTarget', () => {
  it('builds a target only for a thread route', () => {
    expect(routeComposerTarget('project-1', 'thread-a')).toEqual(A)
    expect(routeComposerTarget('project-1', undefined)).toBeNull()
  })
})

describe('composer paths', () => {
  it('builds a return path from the stored project and thread', () => {
    expect(composerReturnPath(A)).toBe('/s/project-1/t/thread-a')
    expect(composerReturnPath({ threadID: 'thread-a' })).toBeNull()
  })
})

describe('composer header', () => {
  it('uses the thread title, falling back to the thread noun', () => {
    expect(composerThreadTitle('Fix the composer')).toBe('Fix the composer')
    expect(composerThreadTitle('  ')).toBe('Untitled thread')
  })
})
