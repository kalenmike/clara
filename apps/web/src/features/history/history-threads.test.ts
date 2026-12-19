import { describe, expect, it } from 'vitest'
import type { ClaraHistoryThread } from '@clara/api-contract'
import { threadFromHistory } from './history-threads'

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

describe('threadFromHistory', () => {
  it('builds a saved thread identity for opening log-backed work offline', () => {
    const thread = threadFromHistory(
      historyThread({
        harnessID: 'harness-a',
        harnessThreadID: 'ses_1',
        directory: '/repo/recorded',
        lastCaptureAt: 9,
      })
    )

    expect(thread).toMatchObject({
      id: 'thread-1',
      title: 'Planning notes',
      harnessID: 'harness-a',
      harnessThreadID: 'ses_1',
      spaceID: 'space-1',
      projectID: 'project-1',
      harnessProjectID: 'project-1',
      location: { directory: '/repo/recorded' },
      time: { created: 1, updated: 2 },
      saved: true,
      history: { source: 'log', status: 'ready', lastCaptureAt: 9 },
    })
  })

  it('prefers a resolved directory and leaves missing titles unset', () => {
    const thread = threadFromHistory(
      historyThread({ title: '  ', directory: '/repo/recorded' }),
      '/repo/demo'
    )

    expect(thread.location.directory).toBe('/repo/demo')
    expect(thread.title).toBeUndefined()
  })

  it('keeps a usable empty directory without a resolved location', () => {
    expect(threadFromHistory(historyThread()).location.directory).toBe('')
  })
})
