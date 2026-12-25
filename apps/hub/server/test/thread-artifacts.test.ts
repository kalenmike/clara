import { describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../src/api/app.ts'
import type { HarnessManager } from '../src/harness/manager.ts'

const ARTIFACT = {
  id: 'a1',
  name: 'plan.md',
  path: '/home/me/.claude/plans/plan.md',
  mime: 'text/markdown',
  size: 6,
  modified: 1,
}

function createTestApi(reply: unknown) {
  const requestFor = vi.fn(async () => Response.json(reply))
  const harness = {
    configured: true,
    list: () => [],
    connection: () => ({ harnessId: 'h1', online: true }),
    requestFor,
    metadata: {
      threadForPublicId: (id: string) =>
        id === 'thread-1' ? { harnessID: 'h1', threadID: 'native/1' } : undefined,
    },
  } as unknown as HarnessManager
  const api = createApiApp(
    {
      harness,
      info: { version: '0.1.0', protocol: 1 },
      startedAt: 1,
      canAccess: () => true,
      sessionCount: () => 0,
      log: () => undefined,
    },
    { token: 'secret' }
  )
  const get = (path: string) =>
    api.fetch(
      new Request(`http://clara.local/v1/threads/${path}`, {
        headers: { authorization: 'Bearer secret' },
      })
    )
  return { get, requestFor }
}

describe('thread artifacts', () => {
  it('lists from the harness that owns the thread', async () => {
    const { get, requestFor } = createTestApi({ data: [ARTIFACT], truncated: false })
    const response = await get('thread-1/artifacts')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: [ARTIFACT], truncated: false })
    expect(requestFor).toHaveBeenCalledWith(
      'h1',
      { method: 'GET', path: '/threads/native%2F1/artifacts' },
      expect.anything()
    )
  })

  it('reads one artifact by ID, with its exact bytes on request', async () => {
    const data = { ...ARTIFACT, encoding: 'base64', content: 'IyBQbGFu', truncated: false }
    const { get, requestFor } = createTestApi({ data })
    expect(await (await get('thread-1/artifacts/a1?raw=true')).json()).toEqual({ data })
    expect(requestFor).toHaveBeenCalledWith(
      'h1',
      { method: 'GET', path: '/threads/native%2F1/artifacts/a1', search: '?raw=true' },
      expect.anything()
    )
  })

  it('rejects unknown threads and anything that is not an ID', async () => {
    const { get, requestFor } = createTestApi({ data: [] })
    expect((await get('missing/artifacts')).status).toBe(404)
    expect((await get('thread-1/artifacts/..%2Fsecret')).status).toBe(400)
    expect(requestFor).not.toHaveBeenCalled()
  })
})
