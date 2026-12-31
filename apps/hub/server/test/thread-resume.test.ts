import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraEvent, ClaraThreadMessage } from '@clara/api-contract'
import type { ApiDependencies } from '../src/api/context.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import type { HarnessRequestInput } from '../src/harness/types.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'
import { MAX_RESUMES, RESUME_WINDOW_MS, ThreadResumeService } from '../src/threads/resume.ts'
import { wasCutOff } from '../src/threads/run-outcome.ts'
import { ThreadRunStore } from '../src/threads/run-store.ts'

const HARNESS = 'harness-a'
const START = 1_800_000_000_000

function assistant(extra: Record<string, unknown> = {}): ClaraThreadMessage {
  return {
    id: 'reply',
    type: 'assistant',
    agent: 'build',
    model: { id: 'm', providerID: 'p' },
    time: { created: 2, completed: 3 },
    content: [],
    ...extra,
  } as ClaraThreadMessage
}

const prompt = { id: 'ask', type: 'user', text: 'Go', time: { created: 1 } } as ClaraThreadMessage
const cutOff = [assistant({ finish: 'tool-calls' }), prompt]
const finished = [assistant({ finish: 'stop' }), prompt]

let dir: string
let db: ClaraDatabase
let runs: ThreadRunStore
let metadata: HarnessMetadataStore
let service: ThreadResumeService
let now: number
let enabled: boolean
let online: boolean
let epoch: number
let active: string[]
let messages: ClaraThreadMessage[]
let thread: Record<string, unknown>
let requests: HarnessRequestInput[]
let onRequest: (input: HarnessRequestInput) => void

function prompts(): HarnessRequestInput[] {
  return requests.filter((input) => input.method === 'POST')
}

function respond(input: HarnessRequestInput): Response {
  requests.push(input)
  onRequest(input)
  if (input.path === '/threads/active') {
    return Response.json(Object.fromEntries(active.map((id) => [id, { type: 'running' }])))
  }
  if (input.path.endsWith('/messages')) return Response.json({ data: messages, cursor: {} })
  if (input.path.endsWith('/synthetic')) {
    const body = JSON.parse(input.body as string) as { text: string }
    return Response.json({
      id: 'inbox',
      threadID: 't1',
      time: { created: 1 },
      delivery: 'steer',
      type: 'synthetic',
      payload: { text: body.text },
    })
  }
  return Response.json(thread)
}

function createService(): ThreadResumeService {
  const harness = {
    metadata,
    list: () => [{ harnessId: HARNESS, online }],
    connection: () => ({ harnessId: HARNESS, online }),
    liveEpoch: () => epoch,
    overlayThread: (_id: string, value: object) => ({
      ...value,
      metadata: metadata.thread(HARNESS, 't1').metadata,
    }),
    requestFor: async (_id: string, input: HarnessRequestInput) => respond(input),
  }
  return new ThreadResumeService({
    deps: { harness, canAccess: () => true } as unknown as ApiDependencies,
    runs,
    events: { subscribe: () => () => undefined },
    enabled: () => enabled,
    log: () => undefined,
    now: () => now,
    settleMs: 0,
  })
}

function emit(type: ClaraEvent['type'], threadID = 't1'): void {
  service.handleEvent({ harnessID: HARNESS, event: { type, data: { threadID } } as ClaraEvent })
}

/** Let one reconciliation finish. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30))
}

/** Drop the adapter with its runs, then bring it back. */
async function restartAdapter(awayMs = 60_000): Promise<void> {
  online = false
  active = []
  service.sync()
  now += awayMs
  online = true
  epoch += 1
  service.sync()
  await settle()
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'clara-thread-resume-'))
  db = openDatabase(join(dir, 'clara.db'))
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1)`
  ).run(HARNESS)
  runs = new ThreadRunStore(db)
  metadata = new HarnessMetadataStore(db, new SpaceStore(db))
  now = START
  enabled = true
  online = true
  epoch = 1
  active = []
  messages = cutOff
  requests = []
  onRequest = () => undefined
  thread = {
    id: 't1',
    harnessProjectID: 'global',
    title: 'Work',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    location: { directory: '/work' },
  }
  service = createService()
  service.start()
  await settle()
})

afterEach(() => {
  service.stop()
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

describe('wasCutOff', () => {
  it.each([
    ['a final reply', finished, false],
    ['a reply that hit its length limit', [assistant({ finish: 'length' })], false],
    ['a real failure', [assistant({ finish: 'error', error: { type: 'x', message: 'y' } })], false],
    ['a reply waiting on tools', cutOff, true],
    ['a reply with no finish', [assistant()], true],
    ['an aborted reply', [assistant({ finish: 'error', rawFinish: 'aborted' })], true],
    ['a prompt with no reply', [prompt, ...finished], true],
    ['an empty transcript', [], false],
  ])('reads %s', (_label, value, expected) => {
    expect(wasCutOff(value)).toBe(expected)
  })
})

describe('thread resume setting', () => {
  it('is off until someone turns it on', () => {
    const settings = new SettingsStore(db)
    expect(settings.getThreadResume()).toBe(false)
    settings.setThreadResume(true)
    expect(new SettingsStore(db).getThreadResume()).toBe(true)
  })
})

describe('ThreadResumeService', () => {
  it('resumes a run the adapter dropped, once', async () => {
    emit('thread.execution.started')
    await restartAdapter()
    expect(prompts().map((input) => input.path)).toEqual(['/threads/t1/synthetic'])
    service.sync()
    await settle()
    expect(prompts()).toHaveLength(1)
  })

  it('resumes after the hub restarts too', async () => {
    emit('thread.execution.started')
    service.stop()
    service = createService()
    service.start()
    await settle()
    expect(prompts()).toHaveLength(1)
  })

  it('records a run that started while the hub was not listening', async () => {
    active = ['t1']
    epoch += 1
    service.sync()
    await settle()
    await restartAdapter()
    expect(prompts()).toHaveLength(1)
  })

  it('leaves a run alone when it is still working or finished meanwhile', async () => {
    emit('thread.execution.started')
    active = ['t1']
    epoch += 1
    service.sync()
    await settle()
    expect(prompts()).toHaveLength(0)
    expect(runs.get(HARNESS, 't1')).toBeDefined()

    messages = finished
    await restartAdapter()
    expect(prompts()).toHaveLength(0)
    expect(runs.get(HARNESS, 't1')).toBeUndefined()
  })

  it.each([
    'thread.execution.succeeded',
    'thread.execution.failed',
    'thread.execution.interrupted',
    'thread.idle',
  ] as const)('forgets a run after %s', async (type) => {
    emit('thread.execution.started')
    emit(type)
    await restartAdapter()
    expect(prompts()).toHaveLength(0)
  })

  it('never resumes a thread someone stopped', async () => {
    emit('thread.execution.started')
    service.stopped(HARNESS, 't1')
    await restartAdapter()
    expect(prompts()).toHaveLength(0)
  })

  it('never resumes an archived thread, even after it is reopened', async () => {
    emit('thread.execution.started')
    metadata.setArchived(HARNESS, 't1', true)
    await restartAdapter()
    metadata.setArchived(HARNESS, 't1', false)
    await restartAdapter()
    expect(prompts()).toHaveLength(0)
  })

  it('skips a thread archived while its transcript loads', async () => {
    emit('thread.execution.started')
    onRequest = (input) => {
      if (input.path.endsWith('/messages')) metadata.setArchived(HARNESS, 't1', true)
    }
    await restartAdapter()
    expect(prompts()).toHaveLength(0)
  })

  it('skips sub-agents and automation threads', async () => {
    emit('thread.execution.started')
    thread.parentID = 'parent'
    await restartAdapter()
    delete thread.parentID
    metadata.setAutomation(HARNESS, 't1', true)
    emit('thread.execution.started')
    await restartAdapter()
    expect(prompts()).toHaveLength(0)
  })

  it('drops cut off runs while the setting is off', async () => {
    enabled = false
    emit('thread.execution.started')
    await restartAdapter()
    enabled = true
    await restartAdapter()
    expect(prompts()).toHaveLength(0)
  })

  it('measures the 24 hour window from when the run was last seen', async () => {
    emit('thread.execution.started')
    now += 2 * RESUME_WINDOW_MS
    service.sync()
    await restartAdapter(RESUME_WINDOW_MS)
    expect(prompts()).toHaveLength(1)

    emit('thread.execution.started')
    await restartAdapter(RESUME_WINDOW_MS + 1)
    expect(prompts()).toHaveLength(1)
  })

  it('stops resuming a run that keeps dying', async () => {
    emit('thread.execution.started')
    for (let index = 0; index < MAX_RESUMES + 2; index += 1) {
      await restartAdapter()
      if (runs.get(HARNESS, 't1')) emit('thread.execution.started')
    }
    expect(prompts()).toHaveLength(MAX_RESUMES)
  })

  it('tries again after a failed check', async () => {
    emit('thread.execution.started')
    onRequest = () => {
      onRequest = () => undefined
      throw new Error('not ready')
    }
    await restartAdapter()
    expect(prompts()).toHaveLength(0)
    service.sync()
    await settle()
    expect(prompts()).toHaveLength(1)
  })

  it('holds a run ended by a closing client until a client opens', async () => {
    emit('thread.execution.started')
    service.closing(HARNESS, 't1')
    emit('thread.execution.interrupted')
    emit('thread.idle')
    // Some harnesses record an ended run like a finished one.
    messages = finished
    await restartAdapter()
    expect(prompts()).toHaveLength(0)

    service.clientOpened()
    await vi.waitFor(() => expect(prompts()).toHaveLength(1))
  })

  it('resumes an idle parent after a closing client stopped its subthreads', async () => {
    active = []
    service.closingRoot(HARNESS, 't1')
    expect(runs.get(HARNESS, 't1')?.state).toBe('closed')

    service.clientOpened()
    await vi.waitFor(() => expect(prompts()).toHaveLength(1))
    expect(prompts()[0]?.path).toBe('/threads/t1/synthetic')
    const body = JSON.parse(prompts()[0]?.body as string) as { text: string }
    expect(body.text).toMatch(/delegated/i)
    expect(body.text).toMatch(/restart/i)
  })

  it('never resumes a subthread independently and removes its row', async () => {
    thread.id = 'child'
    thread.parentID = 'parent'
    emit('thread.execution.started', 'child')
    await restartAdapter()
    expect(prompts()).toHaveLength(0)
    expect(runs.get(HARNESS, 'child')).toBeUndefined()
  })

  it('resumes a fork as a top-level thread', async () => {
    thread.parentID = 'parent'
    thread.fork = {
      threadID: 'parent',
      boundary: { type: 'through', messageID: 'm1' },
    }
    emit('thread.execution.started')
    await restartAdapter()
    expect(prompts()).toHaveLength(1)
  })

  it('leaves a closed parent stopped when resuming is off', async () => {
    enabled = false
    service.closingRoot(HARNESS, 't1')
    service.clientOpened()
    await settle()
    expect(prompts()).toHaveLength(0)
    expect(runs.get(HARNESS, 't1')).toBeUndefined()
  })

  it('does not record archived or automation roots for resume', () => {
    metadata.setArchived(HARNESS, 't1', true)
    service.closingRoot(HARNESS, 't1')
    expect(runs.get(HARNESS, 't1')).toBeUndefined()

    metadata.setArchived(HARNESS, 't1', false)
    metadata.setAutomation(HARNESS, 't1', true)
    service.closingRoot(HARNESS, 't1')
    expect(runs.get(HARNESS, 't1')).toBeUndefined()
  })
})
