import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { HarnessManager } from '../src/harness/manager.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { ArchiveBackfill } from '../src/threads/archive-backfill.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { HarnessOfflineError, type HarnessRequestInput } from '../src/harness/types.ts'

let dir: string
let db: ClaraDatabase
let metadata: HarnessMetadataStore

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function thread(id: string, parentID?: string, fork = false): ClaraThread {
  return {
    id,
    harnessProjectID: 'project-a',
    ...(parentID ? { parentID } : {}),
    ...(fork
      ? { fork: { threadID: parentID ?? '', boundary: { type: 'through', messageID: 'm1' } } }
      : {}),
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/repo/demo' },
  }
}

type FakeOptions = {
  children?: Record<string, ClaraThread[]>
  failingParents?: Set<string>
  online?: boolean
}

function fakeHarness(store: HarnessMetadataStore, options: FakeOptions = {}) {
  const requests: HarnessRequestInput[] = []
  const connection = {
    id: 'connection-a',
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'Harness A',
    transport: 'local' as const,
    online: options.online ?? true,
    capabilities: {},
    isActive: true,
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
  }
  const harness = {
    list: () => [connection],
    connection: (harnessID: string) => (harnessID === 'harness-a' ? connection : undefined),
    metadata: store,
    requestFor: async (harnessID: string, input: HarnessRequestInput): Promise<Response> => {
      if (harnessID !== 'harness-a') return json({ error: 'not found' }, 404)
      if (!connection.online) throw new HarnessOfflineError()
      requests.push(input)
      const search = new URLSearchParams(input.search ?? '')
      if (input.path === '/threads' && input.method === 'GET') {
        const parentID = search.get('parentID') ?? ''
        if (options.failingParents?.has(parentID)) {
          return json({ error: { code: 'failed', message: 'list failed' } }, 503)
        }
        return json({
          data: options.children?.[parentID] ?? [],
          cursor: { previous: null, next: null },
        })
      }
      if (/^\/threads\/[^/]+$/.test(input.path) && input.method === 'PATCH') {
        return new Response(null, { status: 204 })
      }
      return json({ error: 'not found' }, 404)
    },
  } as unknown as HarnessManager
  return { harness, requests, connection }
}

function childListRequests(requests: HarnessRequestInput[]): string[] {
  return requests
    .filter((request) => request.method === 'GET' && request.path === '/threads')
    .map((request) => new URLSearchParams(request.search ?? '').get('parentID') ?? '')
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-archive-backfill-'))
  db = openDatabase(join(dir, 'clara.db'))
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, ?)`
  ).run('harness-a', 'opencode', 1, 1)
  metadata = new HarnessMetadataStore(db, new SpaceStore(db))
})

afterEach(() => {
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

describe('archived sub-agent backfill', () => {
  it('archives nested descendants of threads archived before the cascade', async () => {
    metadata.setArchived('harness-a', 'parent', true)
    const fake = fakeHarness(metadata, {
      children: {
        parent: [thread('child', 'parent'), thread('fork', 'parent', true)],
        child: [thread('grandchild', 'child')],
      },
    })
    const log = vi.fn()
    const backfill = new ArchiveBackfill({ harness: fake.harness, log })

    await backfill.run('harness-a')

    expect(metadata.thread('harness-a', 'child').archivedAt).toBeDefined()
    expect(metadata.thread('harness-a', 'grandchild').archivedAt).toBeDefined()
    expect(metadata.thread('harness-a', 'fork').archivedAt).toBeUndefined()
    expect(metadata.isArchiveBackfilled('harness-a')).toBe(true)
    expect(
      fake.requests.filter((request) => request.method === 'PATCH').map((request) => request.path)
    ).toEqual(['/threads/child', '/threads/grandchild'])
    expect(log).toHaveBeenCalledWith('sub-agent archive backfill complete for harness-a')
  })

  it('does not run again after a harness is marked complete', async () => {
    metadata.setArchived('harness-a', 'parent', true)
    const fake = fakeHarness(metadata, { children: { parent: [thread('child', 'parent')] } })
    const backfill = new ArchiveBackfill({ harness: fake.harness, log: vi.fn() })

    await backfill.run('harness-a')
    const requests = fake.requests.length
    await backfill.run('harness-a')

    expect(fake.requests).toHaveLength(requests)
  })

  it('keeps a harness pending when a root cannot be listed', async () => {
    metadata.setArchived('harness-a', 'parent', true)
    const fake = fakeHarness(metadata, { failingParents: new Set(['parent']) })
    const log = vi.fn()
    const backfill = new ArchiveBackfill({ harness: fake.harness, log })

    await backfill.run('harness-a')

    expect(metadata.isArchiveBackfilled('harness-a')).toBe(false)
    expect(log).toHaveBeenCalledWith(
      'sub-agent archive backfill incomplete for harness-a; retrying later'
    )
  })

  it('walks a root that is also a descendant of an earlier root once', async () => {
    metadata.setArchived('harness-a', 'parent', true)
    metadata.setArchived('harness-a', 'child', true)
    const fake = fakeHarness(metadata, {
      children: {
        parent: [thread('child', 'parent')],
        child: [thread('grandchild', 'child')],
      },
    })
    const backfill = new ArchiveBackfill({ harness: fake.harness, log: vi.fn() })

    await backfill.run('harness-a')

    expect(childListRequests(fake.requests).sort()).toEqual(['child', 'grandchild', 'parent'])
  })
})
