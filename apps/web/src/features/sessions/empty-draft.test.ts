import type { ClaraProjectLocation, ClaraSession } from '@clara/api-contract'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraClient } from '@clara/sdk'
import {
  discardEmptyDraft,
  inspectEmptyDraft,
  selectDraftScopeSessions,
  selectEmptyDraftCandidates,
} from './empty-draft'

function session(overrides: Partial<ClaraSession> = {}): ClaraSession {
  return {
    id: 'session-1',
    title: '',
    projectID: 'project-1',
    time: { created: 1, updated: 1 },
    location: { directory: '/work/project-1' },
    ...overrides,
  } as ClaraSession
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
  session?: ClaraSession | null
  failMessages?: boolean
  failActive?: boolean
  failSession?: boolean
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
    if (input.failSession || input.session === null) throw new Error('not found')
    return input.session ?? session()
  })

  return {
    client: {
      message: { list },
      session: {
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
  it('reports an untitled session with no content as empty', async () => {
    const { client } = clientWith({})

    await expect(inspectEmptyDraft(client, 'session-1')).resolves.toBe('empty')
  })

  it('keeps a session with a title', async () => {
    const { client } = clientWith({ session: session({ title: 'Fix login' }) })

    await expect(inspectEmptyDraft(client, 'session-1')).resolves.toBe('has-content')
  })

  it('keeps a session with a user or assistant message', async () => {
    await expect(
      inspectEmptyDraft(clientWith({ users: [{ id: 'message-1' }] }).client, 'session-1')
    ).resolves.toBe('has-content')
    await expect(
      inspectEmptyDraft(clientWith({ assistants: [{ id: 'message-1' }] }).client, 'session-1')
    ).resolves.toBe('has-content')
  })

  it('keeps a session with a saved inbox draft, a form, or a running agent', async () => {
    await expect(
      inspectEmptyDraft(clientWith({ inbox: [{ id: 'draft-1' }] }).client, 'session-1')
    ).resolves.toBe('has-content')
    await expect(
      inspectEmptyDraft(clientWith({ forms: [{ id: 'form-1' }] }).client, 'session-1')
    ).resolves.toBe('has-content')
    await expect(
      inspectEmptyDraft(
        clientWith({ running: { 'session-1': { type: 'running' } } }).client,
        'session-1'
      )
    ).resolves.toBe('has-content')
  })

  it('keeps an archived or snoozed session', async () => {
    await expect(
      inspectEmptyDraft(
        clientWith({ session: session({ time: { created: 1, updated: 1, archived: 2 } }) }).client,
        'session-1'
      )
    ).resolves.toBe('has-content')
    await expect(
      inspectEmptyDraft(
        clientWith({ session: session({ metadata: { snoozed: true } }) }).client,
        'session-1'
      )
    ).resolves.toBe('has-content')
  })

  it('reports unknown when the session or messages cannot be read', async () => {
    await expect(
      inspectEmptyDraft(clientWith({ failSession: true }).client, 'session-1')
    ).resolves.toBe('unknown')
    await expect(
      inspectEmptyDraft(clientWith({ failMessages: true }).client, 'session-1')
    ).resolves.toBe('unknown')
  })

  it('ignores a form lookup failure because a form needs a message first', async () => {
    await expect(
      inspectEmptyDraft(clientWith({ failForms: true }).client, 'session-1')
    ).resolves.toBe('empty')
  })

  it('uses a supplied running map instead of reading it again', async () => {
    const { client, active } = clientWith({})

    await inspectEmptyDraft(client, 'session-1', { running: {} })

    expect(active).not.toHaveBeenCalled()
  })
})

describe('discardEmptyDraft', () => {
  it('removes an untitled draft with no content', async () => {
    const { client, remove } = clientWith({})

    await expect(discardEmptyDraft(client, 'session-1', () => true)).resolves.toBe('deleted')

    expect(remove).toHaveBeenCalledWith({ sessionID: 'session-1' })
  })

  it('keeps a draft that gained content while the check was in flight', async () => {
    const { client, remove } = clientWith({ users: [{ id: 'message-1' }] })

    await expect(discardEmptyDraft(client, 'session-1', () => true)).resolves.toBe('kept')

    expect(remove).not.toHaveBeenCalled()
  })

  it('keeps a draft the person returned to', async () => {
    const { client, remove } = clientWith({})

    await expect(discardEmptyDraft(client, 'session-1', () => false)).resolves.toBe('kept')

    expect(remove).not.toHaveBeenCalled()
  })

  it('reports a transport failure without removing the draft', async () => {
    const { client, remove } = clientWith({ failMessages: true })

    await expect(discardEmptyDraft(client, 'session-1', () => true)).resolves.toBe('failed')

    expect(remove).not.toHaveBeenCalled()
  })
})

describe('selectDraftScopeSessions', () => {
  const target = location()

  it('keeps drafts recorded in the target project', () => {
    const kept = session({ id: 'kept', projectID: 'project-1' })
    const other = session({ id: 'other', projectID: 'project-2' })

    expect(selectDraftScopeSessions([kept, other], target).map((row) => row.id)).toEqual(['kept'])
  })

  it('drops another project even when it shares the target directory and harness', () => {
    const other = session({
      id: 'other',
      projectID: 'project-2',
      harnessID: 'harness-1',
      location: { directory: '/work/project-1' },
    })

    expect(selectDraftScopeSessions([other], target)).toEqual([])
  })

  it('falls back to harness and directory for a session without a project', () => {
    const legacy = session({
      id: 'legacy',
      projectID: undefined,
      harnessID: 'harness-1',
      location: { directory: '/work/project-1' },
    })
    const elsewhere = session({
      id: 'elsewhere',
      projectID: undefined,
      harnessID: 'harness-2',
      location: { directory: '/work/project-2' },
    })

    expect(selectDraftScopeSessions([legacy, elsewhere], target).map((row) => row.id)).toEqual([
      'legacy',
    ])
  })
})

describe('selectEmptyDraftCandidates', () => {
  const hasNoDraft = () => false

  it('keeps untitled active sessions, newest first', () => {
    const older = session({ id: 'older', time: { created: 1, updated: 1 } })
    const newer = session({ id: 'newer', time: { created: 2, updated: 2 } })

    expect(selectEmptyDraftCandidates([older, newer], hasNoDraft).map((row) => row.id)).toEqual([
      'newer',
      'older',
    ])
  })

  it('skips titled, archived, snoozed, and locally drafted sessions', () => {
    const rows = [
      session({ id: 'untitled' }),
      session({ id: 'titled', title: 'Fix login' }),
      session({ id: 'archived', time: { created: 1, updated: 1, archived: 2 } }),
      session({ id: 'snoozed', metadata: { snoozed: true } }),
      session({ id: 'local' }),
    ]

    expect(
      selectEmptyDraftCandidates(rows, (sessionID) => sessionID === 'local').map((row) => row.id)
    ).toEqual(['untitled'])
  })
})
