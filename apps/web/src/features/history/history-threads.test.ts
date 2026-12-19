import { describe, expect, it } from 'vitest'
import type { ClaraHistoryThread } from '@clara/api-contract'
import {
  historyThreadPath,
  historyThreadStatusLabel,
  historyThreadTitle,
  threadFromHistory,
} from './history-threads'

function historyThread(overrides: Partial<ClaraHistoryThread> = {}): ClaraHistoryThread {
  return {
    threadID: 'thread-1',
    title: 'Planning notes',
    spaceID: 'space-1',
    projectID: 'project-1',
    status: 'ready',
    createdAt: 1,
    updatedAt: 2,
    messageCount: 2,
    ...overrides,
  }
}

describe('historyThreadTitle', () => {
  it('uses the saved title and falls back when it is missing or blank', () => {
    expect(historyThreadTitle(historyThread())).toBe('Planning notes')
    expect(historyThreadTitle(historyThread({ title: '  ' }))).toBe('Untitled thread')
    expect(historyThreadTitle(historyThread({ title: undefined }))).toBe('Untitled thread')
  })
})

describe('historyThreadStatusLabel', () => {
  it('names each capture state clearly', () => {
    expect(historyThreadStatusLabel('pending')).toBe('Importing')
    expect(historyThreadStatusLabel('ready')).toBe('Saved')
    expect(historyThreadStatusLabel('incomplete')).toBe('Incomplete')
  })
})

describe('historyThreadPath', () => {
  it('opens the normal chat route with encoded IDs', () => {
    expect(historyThreadPath(historyThread({ threadID: 'thread/1', spaceID: 'space 1' }))).toBe(
      '/s/space%201/t/thread%2F1'
    )
  })

  it('uses the active Space when the saved thread has no known Space', () => {
    expect(historyThreadPath(historyThread({ spaceID: undefined }), 'fallback-space')).toBe(
      '/s/fallback-space/t/thread-1'
    )
  })

  it('falls back to the root route when no Space is known at all', () => {
    expect(historyThreadPath(historyThread({ spaceID: undefined }))).toBe('/')
    expect(historyThreadPath(historyThread({ spaceID: '  ' }), '  ')).toBe('/')
  })
})

describe('threadFromHistory', () => {
  it('builds a minimal thread identity for read-only history fallback', () => {
    const thread = threadFromHistory(historyThread(), '/repo/demo')

    expect(thread).toMatchObject({
      id: 'thread-1',
      title: 'Planning notes',
      spaceID: 'space-1',
      projectID: 'project-1',
      harnessProjectID: 'project-1',
      location: { directory: '/repo/demo' },
      time: { created: 1, updated: 2 },
    })
  })

  it('keeps a usable empty directory without a resolved location', () => {
    expect(threadFromHistory(historyThread()).location.directory).toBe('')
  })
})
