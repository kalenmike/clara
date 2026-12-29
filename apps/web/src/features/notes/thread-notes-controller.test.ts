import type { ClaraThreadNotes } from '@clara/api-contract'
import type { ClaraThreadNotesUpdateInput } from '@clara/api-client'
import { ClaraApiError } from '@clara/sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThreadNotesController, type ThreadNotesSnapshot } from './thread-notes-controller'

afterEach(() => {
  vi.useRealTimers()
})

function note(body: string, revision: number, threadID = 'thread-1'): ClaraThreadNotes {
  return { threadID, body, revision, updatedAt: revision * 10 }
}

function setup(
  options: {
    cached?: Map<string, ClaraThreadNotes>
    update?: (input: ClaraThreadNotesUpdateInput) => Promise<ClaraThreadNotes>
  } = {}
) {
  const cached = options.cached ?? new Map<string, ClaraThreadNotes>()
  const snapshots: ThreadNotesSnapshot[] = []
  const update =
    options.update ??
    vi.fn(async (input: ClaraThreadNotesUpdateInput) => {
      const next = note(input.body, (input.expectedRevision ?? 0) + 1, input.threadID)
      cached.set(input.threadID, next)
      return next
    })
  const controller = new ThreadNotesController({
    threadID: 'thread-1',
    getClient: () => ({ update }),
    getCached: (id) => cached.get(id),
    cacheNote: (id, saved) => {
      cached.set(id, saved)
    },
    onChange: (snapshot) => snapshots.push(snapshot),
    saveDelayMs: 600,
  })
  return { controller, update, cached, snapshots }
}

describe('ThreadNotesController', () => {
  it('autosaves typed text after the debounce and reports Saved', async () => {
    vi.useFakeTimers()
    const { controller, update } = setup()

    controller.change('hello')
    expect(controller.snapshot()).toMatchObject({ body: 'hello', dirty: true, status: 'saving' })
    expect(update).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(600)
    expect(update).toHaveBeenCalledWith({
      threadID: 'thread-1',
      body: 'hello',
      expectedRevision: 0,
    })
    expect(controller.snapshot()).toMatchObject({
      body: 'hello',
      revision: 1,
      dirty: false,
      status: 'saved',
    })
  })

  it('flushes immediately on blur and cancels the pending timer', async () => {
    vi.useFakeTimers()
    const { controller, update } = setup()

    controller.change('flush me')
    await controller.flush()
    expect(update).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(600)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('keeps local text after a failed save and retries it', async () => {
    vi.useFakeTimers()
    let fail = true
    const update = vi.fn(async (input: ClaraThreadNotesUpdateInput) => {
      if (fail) throw new Error('hub unavailable')
      return note(input.body, 1, input.threadID)
    })
    const { controller } = setup({ update })

    controller.change('keep me')
    await controller.flush()
    expect(controller.snapshot()).toMatchObject({
      body: 'keep me',
      dirty: true,
      status: 'error',
    })

    fail = false
    await controller.retry()
    expect(controller.snapshot()).toMatchObject({
      body: 'keep me',
      revision: 1,
      dirty: false,
      status: 'saved',
    })
  })

  it('does not overwrite a dirty editor when another note arrives', () => {
    const { controller } = setup()

    controller.change('local')
    controller.receive(note('remote', 2))
    expect(controller.snapshot()).toMatchObject({ body: 'local', revision: 0, dirty: true })

    controller.change('')
    controller.receive(note('remote from clean', 3))
    expect(controller.snapshot()).toMatchObject({
      body: 'remote from clean',
      revision: 3,
      dirty: false,
    })
  })

  it('shows a conflict and lets the user reload or keep local edits', async () => {
    vi.useFakeTimers()
    const latest = note('from other device', 2)
    const update = vi.fn(async () => {
      throw new ClaraApiError(409, 'thread_notes_conflict', 'changed', latest)
    })
    const { controller, cached } = setup({ update })

    controller.change('mine')
    await controller.flush()
    expect(controller.snapshot()).toMatchObject({
      body: 'mine',
      status: 'conflict',
      conflict: latest,
      dirty: true,
    })
    expect(cached.get('thread-1')).toEqual(latest)

    controller.reloadLatest()
    expect(controller.snapshot()).toMatchObject({
      body: 'from other device',
      revision: 2,
      dirty: false,
      status: 'saved',
      conflict: undefined,
    })
  })

  it('rebases local edits on the latest revision when keeping mine', async () => {
    vi.useFakeTimers()
    const latest = note('from other device', 2)
    const update = vi
      .fn<(input: ClaraThreadNotesUpdateInput) => Promise<ClaraThreadNotes>>()
      .mockRejectedValueOnce(new ClaraApiError(409, 'thread_notes_conflict', 'changed', latest))
      .mockImplementationOnce(async (input) => note(input.body, 3, input.threadID))
    const { controller } = setup({ update })

    controller.change('mine')
    await controller.flush()
    await controller.keepMine()
    expect(update).toHaveBeenLastCalledWith({
      threadID: 'thread-1',
      body: 'mine',
      expectedRevision: 2,
    })
    expect(controller.snapshot()).toMatchObject({
      body: 'mine',
      revision: 3,
      dirty: false,
      status: 'saved',
      conflict: undefined,
    })
  })

  it('saves edits typed while a save is in flight after it finishes', async () => {
    vi.useFakeTimers()
    let resolveFirst: ((value: ClaraThreadNotes) => void) | undefined
    const update = vi
      .fn<(input: ClaraThreadNotesUpdateInput) => Promise<ClaraThreadNotes>>()
      .mockImplementationOnce(
        (input) =>
          new Promise((resolve) => {
            resolveFirst = resolve
            void input
          })
      )
      .mockImplementationOnce(async (input) => note(input.body, 2, input.threadID))
    const { controller } = setup({ update })

    controller.change('first')
    const firstSave = controller.flush()
    controller.change('second')
    resolveFirst?.(note('first', 1))
    await firstSave
    await vi.advanceTimersByTimeAsync(600)
    expect(update).toHaveBeenLastCalledWith({
      threadID: 'thread-1',
      body: 'second',
      expectedRevision: 1,
    })
    expect(controller.snapshot()).toMatchObject({ body: 'second', revision: 2, status: 'saved' })
  })

  it('keeps an in-flight save on its own thread while another thread saves', async () => {
    let releaseFirst: ((value: ClaraThreadNotes) => void) | undefined
    const cached = new Map<string, ClaraThreadNotes>()
    const update = vi.fn((input: ClaraThreadNotesUpdateInput) => {
      if (input.threadID === 'thread-1' && !releaseFirst) {
        return new Promise<ClaraThreadNotes>((resolve) => {
          releaseFirst = resolve
        })
      }
      return Promise.resolve(note(input.body, (input.expectedRevision ?? 0) + 1, input.threadID))
    })
    const controllerFor = (threadID: string) =>
      new ThreadNotesController({
        threadID,
        getClient: () => ({ update }),
        getCached: (id) => cached.get(id),
        cacheNote: (id, saved) => {
          cached.set(id, saved)
        },
        onChange: () => {},
      })

    const first = controllerFor('thread-1')
    const second = controllerFor('thread-2')
    first.change('first thread')
    const firstSave = first.flush()
    second.change('second thread')
    await second.flush()

    expect(cached.get('thread-2')).toMatchObject({ threadID: 'thread-2', body: 'second thread' })
    releaseFirst?.(note('first thread', 1, 'thread-1'))
    await firstSave

    expect(update).toHaveBeenCalledWith({
      threadID: 'thread-1',
      body: 'first thread',
      expectedRevision: 0,
    })
    expect(cached.get('thread-1')).toMatchObject({ threadID: 'thread-1', body: 'first thread' })
    expect(second.snapshot()).toMatchObject({
      threadID: 'thread-2',
      body: 'second thread',
      dirty: false,
    })
  })
})
