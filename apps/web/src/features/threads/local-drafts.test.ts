import type { ClaraThread } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notifyDraftChanges, draftChangeRevision } from '@/lib/draft-events'
import { LEGACY_OWN_DRAFTS_KEY, readDraft, saveDraft } from '@/lib/storage'
import {
  clearLocalDraft,
  createLocalDraft,
  createThreadFromLocalDraft,
  isLocalDraftID,
  localDraftThreads,
  localDraftToThread,
  migrateLegacyOwnDrafts,
  readLocalDraft,
  readLocalDrafts,
  removeLocalDraft,
  selectReusableLocalDraft,
  updateLocalDraft,
} from './local-drafts'

let store: Map<string, string>

beforeEach(() => {
  store = new Map()
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  }
  vi.stubGlobal('window', { localStorage })
  vi.stubGlobal('localStorage', localStorage)
})

afterEach(() => vi.unstubAllGlobals())

function draftInput(overrides: Partial<Parameters<typeof createLocalDraft>[0]> = {}) {
  return {
    spaceID: 'space-1',
    projectID: 'project-1',
    locationID: 'location-1',
    harnessID: 'harness-1',
    directory: '/work/project-1',
    harnessProjectID: 'harness-project-1',
    ...overrides,
  }
}

describe('local draft store', () => {
  it('creates, updates, and clears a local draft with its text', () => {
    const draft = createLocalDraft(draftInput({ title: 'Forwarded' }))
    expect(isLocalDraftID(draft.id)).toBe(true)
    expect(readLocalDraft(draft.id)).toMatchObject({
      id: draft.id,
      spaceID: 'space-1',
      title: 'Forwarded',
    })

    saveDraft(draft.id, 'half a thought')
    expect(readDraft(draft.id)).toBe('half a thought')
    expect(localDraftThreads('space-1').map((thread) => thread.id)).toEqual([draft.id])
    expect(localDraftThreads('space-2')).toEqual([])

    const updated = updateLocalDraft(draft.id, {
      model: { id: 'model-1', providerID: 'provider-1' },
    })
    expect(updated?.model).toEqual({ id: 'model-1', providerID: 'provider-1' })

    clearLocalDraft(draft.id)
    expect(readLocalDraft(draft.id)).toBeUndefined()
    expect(readDraft(draft.id)).toBe('')
  })

  it('notifies listeners when draft text or metadata changes', () => {
    const seen: number[] = []
    const before = draftChangeRevision()
    const draft = createLocalDraft(draftInput())
    saveDraft(draft.id, 'typed')
    notifyDraftChanges()
    seen.push(draftChangeRevision())
    expect(seen[0]).toBeGreaterThan(before)
    removeLocalDraft(draft.id)
    expect(readLocalDrafts()).toEqual([])
  })

  it('hides a local draft from the sidebar until it has text', () => {
    const draft = createLocalDraft(draftInput())
    expect(localDraftThreads('space-1')).toEqual([])
    saveDraft(draft.id, '   ')
    expect(localDraftThreads('space-1')).toEqual([])
    saveDraft(draft.id, 'hello')
    expect(localDraftThreads('space-1')).toHaveLength(1)
  })

  it('turns a local draft into an unsent draft thread', () => {
    const draft = createLocalDraft(draftInput({ model: { id: 'm', providerID: 'p' } }))
    const thread = localDraftToThread(draft)
    expect(thread).toMatchObject({
      id: draft.id,
      harnessID: 'harness-1',
      projectID: 'project-1',
      signals: { last: 'none', awaitingInput: false },
      location: { directory: '/work/project-1' },
    })
  })

  it('reuses only an empty draft in the same project, harness, and folder', () => {
    const main = createLocalDraft(draftInput())
    createLocalDraft(draftInput({ directory: '/work/copy' }))
    const target = {
      projectID: 'project-1',
      harnessID: 'harness-1',
      directory: '/work/project-1',
    }
    expect(selectReusableLocalDraft(readLocalDrafts(), target)?.id).toBe(main.id)
    expect(
      selectReusableLocalDraft(readLocalDrafts(), { ...target, projectID: 'project-2' })
    ).toBeUndefined()
    expect(
      selectReusableLocalDraft(readLocalDrafts(), { ...target, harnessID: 'harness-2' })
    ).toBeUndefined()
    expect(
      selectReusableLocalDraft(readLocalDrafts(), { ...target, directory: '/work/elsewhere' })
    ).toBeUndefined()
  })
})

describe('createThreadFromLocalDraft', () => {
  it('sends the local draft settings on first creation', async () => {
    const draft = createLocalDraft(
      draftInput({
        title: 'Fix login',
        agent: 'plan',
        model: { id: 'model-1', providerID: 'provider-1', variant: 'high' },
        mode: {
          kind: 'plan',
          label: 'Plan',
          optionID: 'plan',
          planAvailable: true,
        },
      })
    )
    const create = vi.fn(async () => ({ id: 'thread-real' }) as ClaraThread)
    const client = { thread: { create } } as unknown as ClaraClient

    const created = await createThreadFromLocalDraft(client, draft)

    expect(created.id).toBe('thread-real')
    expect(create).toHaveBeenCalledWith({
      title: 'Fix login',
      agent: 'plan',
      mode: 'plan',
      model: { id: 'model-1', providerID: 'provider-1', variant: 'high' },
      harnessID: 'harness-1',
      spaceID: 'space-1',
      projectID: 'project-1',
      locationID: 'location-1',
      location: { directory: '/work/project-1' },
    })
  })
})

describe('migrateLegacyOwnDrafts', () => {
  function thread(overrides: Partial<ClaraThread> = {}): ClaraThread {
    return {
      id: 'thread-1',
      harnessID: 'harness-1',
      spaceID: 'space-1',
      projectID: 'project-1',
      harnessProjectID: 'harness-project-1',
      location: { directory: '/work/project-1' },
      time: { created: 1, updated: 1 },
      signals: { last: 'none', awaitingInput: false, lastError: false, planReply: false },
      ...overrides,
    } as ClaraThread
  }

  function clientFor(threads: Map<string, ClaraThread>) {
    const remove = vi.fn(async () => undefined)
    return {
      client: {
        thread: {
          get: vi.fn(async ({ threadID }: { threadID: string }) => {
            const found = threads.get(threadID)
            if (!found) throw new Error('not found')
            return found
          }),
          remove,
        },
      } as unknown as ClaraClient,
      remove,
    }
  }

  it('moves an empty legacy hub draft to a local draft and deletes it from the hub', async () => {
    store.set(LEGACY_OWN_DRAFTS_KEY, JSON.stringify(['thread-1']))
    saveDraft('thread-1', 'half typed')
    const { client, remove } = clientFor(new Map([['thread-1', thread()]]))

    await migrateLegacyOwnDrafts(client)

    const drafts = readLocalDrafts()
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({
      spaceID: 'space-1',
      projectID: 'project-1',
      harnessID: 'harness-1',
      harnessProjectID: 'harness-project-1',
    })
    expect(readDraft(drafts[0]!.id)).toBe('half typed')
    expect(readDraft('thread-1')).toBe('')
    expect(remove).toHaveBeenCalledWith({ threadID: 'thread-1' })
    expect(store.has(LEGACY_OWN_DRAFTS_KEY)).toBe(false)
  })

  it('keeps a legacy thread that gained content', async () => {
    store.set(LEGACY_OWN_DRAFTS_KEY, JSON.stringify(['thread-1']))
    const { client, remove } = clientFor(
      new Map([
        [
          'thread-1',
          thread({
            title: 'Real work',
            signals: { last: 'user', awaitingInput: false, lastError: false, planReply: false },
          }),
        ],
      ])
    )

    await migrateLegacyOwnDrafts(client)

    expect(readLocalDrafts()).toEqual([])
    expect(remove).not.toHaveBeenCalled()
    expect(store.has(LEGACY_OWN_DRAFTS_KEY)).toBe(false)
  })
})
