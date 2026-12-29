import { describe, expect, it } from 'vitest'
import { harnessKey, queryKeys } from '../src/query-keys.ts'

describe('queryKeys space aggregates', () => {
  it('keeps presence and stats out of the thread-list prefix', () => {
    expect(queryKeys.spacePresence('space')[0]).not.toBe('threads')
    expect(queryKeys.spaceStats('space')[0]).not.toBe('threads')
  })
})

describe('queryKeys thread lists', () => {
  it('keeps archived lists out of the active thread prefix', () => {
    expect(queryKeys.archivedThreads('space')).toEqual(['archived-threads', 'space'])
    expect(queryKeys.archivedThreads(null)).toEqual(['archived-threads', 'all'])
    expect(queryKeys.archivedThreads('space')[0]).not.toBe('threads')
    expect(queryKeys.archivedThreads('space').slice(0, 1)).toEqual(queryKeys.archivedThreadsRoot)
  })
})

describe('queryKeys history threads', () => {
  it('keys filtered listings under the history threads prefix', () => {
    expect(queryKeys.historyThreads()).toEqual(['history', 'threads', 'all', 'all', 'all', 'all'])
    expect(queryKeys.historyThreads({ status: 'ready', space: 's1' })).toEqual([
      'history',
      'threads',
      'ready',
      's1',
      'all',
      'all',
    ])
    expect(queryKeys.historyThreads({ status: 'ready' }).slice(0, 2)).toEqual(
      queryKeys.historyThreadsRoot
    )
  })
})

describe('queryKeys cases', () => {
  it('scopes case lists by space and view under one root, defaulting to open', () => {
    expect(queryKeys.casesRoot).toEqual(['cases'])
    expect(queryKeys.cases('space')).toEqual(['cases', 'space', 'open'])
    expect(queryKeys.cases('space', 'archived')).toEqual(['cases', 'space', 'archived'])
    expect(queryKeys.cases(null)).toEqual(['cases', 'all', 'open'])
    expect(queryKeys.cases('space', 'archived')[0]).toBe(queryKeys.casesRoot[0])
  })

  it('keys one case outside the list prefix', () => {
    expect(queryKeys.case('c1')).toEqual(['case', 'c1'])
    expect(queryKeys.case('c1')[0]).not.toBe('cases')
  })
})

describe('queryKeys harness scope', () => {
  it('marks an omitted harness as unknown', () => {
    expect(harnessKey(undefined)).toBe('none')
    expect(queryKeys.agents()).toEqual(['agents', 'none'])
    expect(queryKeys.models(undefined)).toEqual(['models', 'none'])
    expect(queryKeys.providers()).toEqual(['providers', 'none'])
    expect(queryKeys.commands()).toEqual(['commands', 'none'])
  })

  it('keys the shared favorite model list once for the hub', () => {
    expect(queryKeys.modelFavorites).toEqual(['model-favorites'])
  })

  it('keeps catalogs and location data separate per harness', () => {
    expect(queryKeys.agents('one')).not.toEqual(queryKeys.agents('two'))
    expect(queryKeys.models('one')).toEqual(['models', 'one'])
    expect(queryKeys.skills('/repo', 'one')).toEqual(['skills', '/repo', 'one'])
    expect(queryKeys.references('/repo', 'two')).toEqual(['references', '/repo', 'two'])
    expect(queryKeys.vcsInfo('/repo', 'one')).toEqual(['vcs', 'info', '/repo', 'one'])
    expect(queryKeys.vcsSummary('/repo', 'one')).toEqual(['vcs', 'summary', '/repo', 'one'])
    expect(queryKeys.vcsSummary(undefined, undefined)).toEqual(['vcs', 'summary', 'global', 'none'])
    expect(queryKeys.vcsChanges('/repo', 'working', undefined, 'one')).toEqual([
      'vcs',
      'changes',
      '/repo',
      'working',
      '',
      'one',
    ])
    expect(queryKeys.vcsDiff('/repo', 'branch', 'abc1234', 'one')).toEqual([
      'vcs',
      'diff',
      '/repo',
      'branch',
      'abc1234',
      'one',
    ])
  })

  it('scopes git history by base and harness', () => {
    expect(queryKeys.gitCommits('/repo', 'abc1234', 'one')).toEqual([
      'git',
      'commits',
      '/repo',
      'abc1234',
      'one',
    ])
    expect(queryKeys.gitCommits(undefined, undefined)).toEqual([
      'git',
      'commits',
      'global',
      '',
      'none',
    ])
  })

  it('scopes host directory lists by harness and path', () => {
    expect(queryKeys.directories).toEqual(['directories'])
    expect(queryKeys.directoryList('one', '/home')).toEqual(['directories', 'list', 'one', '/home'])
    expect(queryKeys.directoryList(undefined, undefined)).toEqual([
      'directories',
      'list',
      'none',
      '',
    ])
    expect(queryKeys.directoryList('one', '/home')[0]).toBe(queryKeys.directories[0])
  })

  it('scopes pending permissions but keeps a cross-harness prefix', () => {
    expect(queryKeys.permissionsFor('/repo', 'one')).toEqual(['permissions', '/repo', 'one'])
    expect(queryKeys.permissionsFor('/repo', undefined)).toEqual(['permissions', '/repo', 'none'])
    expect(queryKeys.permissionsFor('/repo', 'one').slice(0, 1)).toEqual(queryKeys.permissions)
  })
})
