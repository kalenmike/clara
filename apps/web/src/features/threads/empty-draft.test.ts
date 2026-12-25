import type { ClaraProjectLocation, ClaraThread } from '@clara/api-contract'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraClient } from '@clara/sdk'
import {
  canResetDraft,
  discardEmptyDraft,
  findOwnEmptyDrafts,
  inspectEmptyDraft,
  selectDraftScopeThreads,
} from './empty-draft'
import { clearLiveInput, setLiveInput } from '@/features/chat/unsent-input'
import { readOwnDrafts, rememberOwnDraft, saveDraft } from '@/lib/storage'

beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    },
  })
  clearLiveInput()
})

afterEach(() => vi.unstubAllGlobals())

function thread(overrides: Partial<ClaraThread> = {}): ClaraThread {
  return {
    id: 'thread-1',
    title: '',
    projectID: 'project-1',
    time: { created: 1, updated: 1 },
    location: { directory: '/work/project-1' },
    ...overrides,
  } as ClaraThread
}

function location(overrides: Partial<ClaraProjectLocation> = {}): ClaraProjectLocation {
  return {
    id: 'location-1',
    projectID: 'project-1',
    harnessID: 'harness-1',
    harnessKind: 'test',
    harnessLabel: 'Test harness',
    online: true,
    directory: '/work/project-1',
    canonical: '/work/project-1',
    harnessProjectIDs: ['harness-project-1'],
    linked: true,
    ...overrides,
  } as ClaraProjectLocation
}

function clientWith(input: {
  users?: unknown[]
  assistants?: unknown[]
  inbox?: unknown[]
  forms?: unknown[]
  running?: Record<string, unknown>
  thread?: ClaraThread | null
  failMessages?: boolean
  failActive?: boolean
  failThread?: boolean
  failForms?: boolean
}): {
  client: ClaraClient
  remove: ReturnType<typeof vi.fn>
  list: ReturnType<typeof vi.fn>
  active: ReturnType<typeof vi.fn>
  forms: ReturnType<typeof vi.fn>
} {
  const remove = vi.fn(async () => undefined)
  const list = vi.fn(async (request: { type?: string }) => {
    if (input.failMessages) throw new Error('unreachable')
    const data =
      request.type === 'user'
        ? (input.users ?? [])
        : request.type === 'assistant'
          ? (input.assistants ?? [])
          : []
    return { data, cursor: {} }
  })
  const inbox = vi.fn(async () => input.inbox ?? [])
  const active = vi.fn(async () => {
    if (input.failActive) throw new Error('unreachable')
    return input.running ?? {}
  })
  const forms = vi.fn(async () => {
    if (input.failForms) throw new Error('unreachable')
    return input.forms ?? []
  })
  const get = vi.fn(async () => {
    if (input.failThread || input.thread === null) throw new Error('not found')
    return input.thread ?? thread()
  })

  return {
    client: {
      message: { list },
      thread: {
        get,
        active,
        inbox: { list: inbox },
        form: { list: forms },
        remove,
      },
    } as unknown as ClaraClient,
    remove,
    list,
    active,
    forms,
  }
}

describe('inspectEmptyDraft', () => {
  it('reports an untitled thread with no content as empty', async () => {
    const { client } = clientWith({})

    await expect(inspectEmptyDraft(client, 'thread-1')).resolves.toBe('empty')
  })

  it('keeps a thread with a title', async () => {
    const { client } = clientWith({ thread: thread({ title: 'Fix login' }) })

    await expect(inspectEmptyDraft(client, 'thread-1')).resolves.toBe('has-content')
  })

  it('keeps a thread with a user or assistant message', async () => {
    await expect(
      inspectEmptyDraft(clientWith({ users: [{ id: 'message-1' }] }).client, 'thread-1')
    ).resolves.toBe('has-content')
    await expect(
      inspectEmptyDraft(clientWith({ assistants: [{ id: 'message-1' }] }).client, 'thread-1')
    ).resolves.toBe('has-content')
  })

  it('keeps a thread with a saved inbox draft, a form, or a running agent', async () => {
    await expect(
      inspectEmptyDraft(clientWith({ inbox: [{ id: 'draft-1' }] }).client, 'thread-1')
    ).resolves.toBe('has-content')
    await expect(
      inspectEmptyDraft(clientWith({ forms: [{ id: 'form-1' }] }).client, 'thread-1')
    ).resolves.toBe('has-content')
    await expect(
      inspectEmptyDraft(
        clientWith({ running: { 'thread-1': { type: 'running' } } }).client,
        'thread-1'
      )
    ).resolves.toBe('has-content')
  })

  it('keeps an archived or snoozed thread', async () => {
    await expect(
      inspectEmptyDraft(
        clientWith({ thread: thread({ time: { created: 1, updated: 1, archived: 2 } }) }).client,
        'thread-1'
      )
    ).resolves.toBe('has-content')
    await expect(
      inspectEmptyDraft(
        clientWith({ thread: thread({ metadata: { snoozed: true } }) }).client,
        'thread-1'
      )
    ).resolves.toBe('has-content')
  })

  it('reports unknown when the thread or messages cannot be read', async () => {
    await expect(
      inspectEmptyDraft(clientWith({ failThread: true }).client, 'thread-1')
    ).resolves.toBe('unknown')
    await expect(
      inspectEmptyDraft(clientWith({ failMessages: true }).client, 'thread-1')
    ).resolves.toBe('unknown')
  })

  it('ignores a form lookup failure because a form needs a message first', async () => {
    await expect(
      inspectEmptyDraft(clientWith({ failForms: true }).client, 'thread-1')
    ).resolves.toBe('empty')
  })

  it('uses a supplied running map instead of reading it again', async () => {
    const { client, active } = clientWith({})

    await inspectEmptyDraft(client, 'thread-1', { running: {} })

    expect(active).not.toHaveBeenCalled()
  })
})

describe('discardEmptyDraft', () => {
  it('removes an untitled draft with no content', async () => {
    const { client, remove } = clientWith({})

    await expect(discardEmptyDraft(client, 'thread-1', () => true)).resolves.toBe('deleted')

    expect(remove).toHaveBeenCalledWith({ threadID: 'thread-1' })
  })

  it('keeps a draft that gained content while the check was in flight', async () => {
    const { client, remove } = clientWith({ users: [{ id: 'message-1' }] })

    await expect(discardEmptyDraft(client, 'thread-1', () => true)).resolves.toBe('kept')

    expect(remove).not.toHaveBeenCalled()
  })

  it('keeps a draft the person returned to', async () => {
    const { client, remove } = clientWith({})

    await expect(discardEmptyDraft(client, 'thread-1', () => false)).resolves.toBe('kept')

    expect(remove).not.toHaveBeenCalled()
  })

  it('reports a transport failure without removing the draft', async () => {
    const { client, remove } = clientWith({ failMessages: true })

    await expect(discardEmptyDraft(client, 'thread-1', () => true)).resolves.toBe('failed')

    expect(remove).not.toHaveBeenCalled()
  })
})

describe('selectDraftScopeThreads', () => {
  const target = location()

  it('keeps drafts recorded in the target project', () => {
    const kept = thread({ id: 'kept', projectID: 'project-1' })
    const other = thread({ id: 'other', projectID: 'project-2' })

    expect(selectDraftScopeThreads([kept, other], target).map((row) => row.id)).toEqual(['kept'])
  })

  it('drops another project even when it shares the target directory and harness', () => {
    const other = thread({
      id: 'other',
      projectID: 'project-2',
      harnessID: 'harness-1',
      location: { directory: '/work/project-1' },
    })

    expect(selectDraftScopeThreads([other], target)).toEqual([])
  })

  it('falls back to harness and directory for a thread without a project', () => {
    const legacy = thread({
      id: 'legacy',
      projectID: undefined,
      harnessID: 'harness-1',
      location: { directory: '/work/project-1' },
    })
    const elsewhere = thread({
      id: 'elsewhere',
      projectID: undefined,
      harnessID: 'harness-2',
      location: { directory: '/work/project-2' },
    })

    expect(selectDraftScopeThreads([legacy, elsewhere], target).map((row) => row.id)).toEqual([
      'legacy',
    ])
  })
})

describe('findOwnEmptyDrafts', () => {
  it('ignores a draft another browser created', async () => {
    const { client, active } = clientWith({})

    await expect(findOwnEmptyDrafts(client)).resolves.toEqual([])
    expect(active).not.toHaveBeenCalled()
  })

  it('finds an empty draft created here', async () => {
    rememberOwnDraft('thread-1')

    const found = await findOwnEmptyDrafts(clientWith({}).client)

    expect(found.map((row) => row.id)).toEqual(['thread-1'])
  })

  it('skips a draft with cached text but keeps it on record', async () => {
    rememberOwnDraft('thread-1')
    saveDraft('thread-1', 'half a thought')

    await expect(findOwnEmptyDrafts(clientWith({}).client)).resolves.toEqual([])

    saveDraft('thread-1', '')
    await expect(findOwnEmptyDrafts(clientWith({}).client)).resolves.toHaveLength(1)
  })

  it('skips a draft whose only input is an attachment', async () => {
    rememberOwnDraft('thread-1')
    setLiveInput('thread-1', true)

    await expect(findOwnEmptyDrafts(clientWith({}).client)).resolves.toEqual([])
  })

  it('forgets a draft once it has content', async () => {
    rememberOwnDraft('thread-1')

    await findOwnEmptyDrafts(clientWith({ users: [{ id: 'message-1' }] }).client)

    expect(readOwnDrafts()).toEqual([])
  })

  it('keeps a draft it cannot read for a later try', async () => {
    rememberOwnDraft('thread-1')

    await expect(findOwnEmptyDrafts(clientWith({ failThread: true }).client)).resolves.toEqual([])

    expect(readOwnDrafts()).toEqual(['thread-1'])
  })
})

describe('canResetDraft', () => {
  const model = { id: 'model', providerID: 'provider' }

  it('needs a named model and mode to replace the ones already set', () => {
    const configured = thread({
      model,
      mode: { kind: 'plan', label: 'Plan', planAvailable: true },
    })

    expect(canResetDraft(configured, { model, mode: 'act' })).toBe(true)
    expect(canResetDraft(configured, { mode: 'act' })).toBe(false)
    expect(canResetDraft(configured, { model })).toBe(false)
  })

  it('accepts a draft that never had either', () => {
    expect(canResetDraft(thread(), {})).toBe(true)
  })
})

describe('selectDraftScopeThreads with several folders', () => {
  it('does not reuse a draft from another copy of the project', () => {
    const target = location({ id: 'main' })
    const copy = location({ id: 'copy', directory: '/work/copy', canonical: '/work/copy' })
    const inCopy = thread({
      id: 'in-copy',
      harnessID: 'harness-1',
      location: { directory: '/work/copy' },
    })
    expect(selectDraftScopeThreads([inCopy], target, [target, copy])).toEqual([])
    expect(selectDraftScopeThreads([inCopy], copy, [target, copy])).toHaveLength(1)
  })
})
