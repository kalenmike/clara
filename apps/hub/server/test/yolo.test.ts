import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessEvent } from '../src/harness/events.ts'
import { YoloService } from '../src/permissions/yolo.ts'
import { closeDatabase, openDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'

type Call = { harnessID: string; method: string; path: string; search?: string; body?: string }

const HARNESSES = ['claude', 'opencode', 'codex', 'pi', 'antigravity']

function permission(id: string, action = 'bash') {
  return { id, threadID: 'thread-1', action, resources: ['touch x'] }
}

function asked(harnessID: string, id: string, action?: string): HarnessEvent {
  return {
    harnessID,
    event: { type: 'permission.asked', data: permission(id, action) } as unknown as ClaraEvent,
  }
}

function setup(respond: (call: Call) => Response | Promise<Response> = () => noContent()) {
  const calls: Call[] = []
  const released: HarnessEvent[] = []
  const state = { enabled: true, access: true }
  const deps = {
    canAccess: () => state.access,
    harness: {
      list: () => HARNESSES.map((harnessId) => ({ harnessId, online: harnessId !== 'pi' })),
      requestFor: async (harnessID: string, input: Omit<Call, 'harnessID'>) => {
        const call = { harnessID, ...input }
        calls.push(call)
        return respond(call)
      },
    },
  } as unknown as ApiDependencies
  const service = new YoloService({
    deps,
    enabled: () => state.enabled,
    release: (frame) => released.push(frame),
    log: () => undefined,
  })
  const replies = () => calls.filter((call) => call.method === 'POST')
  return { service, state, calls, replies, released }
}

function noContent(): Response {
  return new Response(null, { status: 204 })
}

describe('YOLO setting', () => {
  it('defaults off and persists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-yolo-'))
    const db = openDatabase(join(dir, 'clara.db'))
    try {
      expect(new SettingsStore(db).getYolo()).toBe(false)
      new SettingsStore(db).setYolo(true)
      expect(new SettingsStore(db).getYolo()).toBe(true)
      expect(() => new SettingsStore(db).setYolo('on' as never)).toThrow(/boolean/)
    } finally {
      closeDatabase(db)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('YoloService', () => {
  it.each(HARNESSES)('approves a %s request once and holds it from clients', async (harnessID) => {
    const { service, replies, released } = setup()
    expect(service.intercept(asked(harnessID, 'p/1'))).toBe(true)
    await vi.waitFor(() => expect(replies()).toHaveLength(1))
    expect(replies()[0]).toMatchObject({
      harnessID,
      path: '/threads/thread-1/permissions/p%2F1/reply',
      body: JSON.stringify({ decision: 'once' }),
    })
    expect(released).toEqual([])
  })

  it('approves a Claude Code plan', async () => {
    const { service, replies } = setup()
    expect(service.intercept(asked('claude', 'plan', 'ExitPlanMode'))).toBe(true)
    await vi.waitFor(() => expect(replies()).toHaveLength(1))
  })

  it('leaves requests alone while off or while harness access is disabled', async () => {
    const { service, state, calls } = setup()
    state.enabled = false
    expect(service.intercept(asked('claude', 'p1'))).toBe(false)
    await service.sweep()
    state.enabled = true
    state.access = false
    expect(service.intercept(asked('claude', 'p1'))).toBe(false)
    await service.sweep()
    expect(calls).toEqual([])
  })

  it('never answers questions', () => {
    const { service, calls } = setup()
    const event = { type: 'form.created', data: { form: { id: 'f1' } } } as unknown as ClaraEvent
    expect(service.intercept({ harnessID: 'claude', event })).toBe(false)
    expect(calls).toEqual([])
  })

  it('releases the request to clients when the reply fails', async () => {
    const { service, released } = setup(() => new Response('down', { status: 500 }))
    const frame = asked('codex', 'p1')
    service.intercept(frame)
    await vi.waitFor(() => expect(released).toEqual([frame]))
  })

  it('does not release a request that is already answered or withdrawn', async () => {
    const gone = setup(() => new Response('gone', { status: 404 }))
    gone.service.intercept(asked('codex', 'p1'))
    let fail: (response: Response) => void = () => undefined
    const raced = setup(() => new Promise<Response>((resolve) => (fail = resolve)))
    raced.service.intercept(asked('codex', 'p2'))
    await vi.waitFor(() => expect(raced.replies()).toHaveLength(1))
    const replied = {
      type: 'permission.replied',
      data: { threadID: 'thread-1', requestID: 'p2', reply: 'reject' },
    } as unknown as ClaraEvent
    expect(raced.service.intercept({ harnessID: 'codex', event: replied })).toBe(false)
    fail(new Response('down', { status: 500 }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(gone.released).toEqual([])
    expect(raced.released).toEqual([])
  })

  it('sweeps waiting requests across directories once each, on online harnesses', async () => {
    const { service, replies, calls } = setup((call) => {
      if (call.method === 'POST') return noContent()
      if (call.path === '/threads/active') {
        return Response.json({ 'thread-1': { type: 'running' } })
      }
      if (call.path === '/permissions') {
        const data = call.search ? [permission('p1'), permission('p2')] : [permission('p1')]
        return Response.json({ location: { directory: '/repo' }, data })
      }
      return Response.json({
        id: 'thread-1',
        projectID: 'project',
        title: 'Thread',
        time: { created: 1, updated: 1 },
        location: { directory: '/repo' },
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      })
    })
    await service.sweep('opencode')
    expect(
      replies()
        .map((call) => call.path)
        .sort()
    ).toEqual(['/threads/thread-1/permissions/p1/reply', '/threads/thread-1/permissions/p2/reply'])
    calls.length = 0
    await service.sweep('pi')
    expect(calls).toEqual([])
  })
})
