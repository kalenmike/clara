import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { AdapterError } from '../src/errors.ts'
import {
  directoryQuery,
  messageListQuery,
  registerHostRoutes,
  threadListQuery,
  type HostRouteOptions,
} from '../src/host-routes.ts'

function app(options?: HostRouteOptions): Hono {
  const hono = new Hono()
  registerHostRoutes(hono, options)
  hono.get('/thread-query', (c) => c.json(threadListQuery(c)))
  hono.get('/message-query', (c) => c.json(messageListQuery(c)))
  hono.get('/directory-query', (c) => c.json({ directory: directoryQuery(c) }))
  hono.onError((error, c) => {
    if (!(error instanceof AdapterError)) throw error
    return c.json({ error: { code: error.code, message: error.message } }, error.status as 400)
  })
  return hono
}

function project(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'clara-host-routes-')))
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src', 'note.txt'), 'hello\n')
  return root
}

const query = (directory: string) => `directory=${encodeURIComponent(directory)}`

describe('registerHostRoutes', () => {
  it('describes a location by its canonical directory', async () => {
    const root = project()
    const response = await app().request(`/harness/v1/locations?${query(join(root, 'src', '..'))}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      directory: join(root, 'src', '..'),
      harnessProject: { id: root, directory: root, canonical: root },
    })
  })

  it('rejects a location that is missing or not given', async () => {
    const missing = await app().request(`/harness/v1/locations?${query('/nonexistent/clara')}`)
    expect(missing.status).toBe(404)
    expect((await missing.json()).error.code).toBe('LocationNotFoundError')
    const none = await app().request('/harness/v1/locations')
    expect(none.status).toBe(400)
  })

  it('lists and reads files under the directory', async () => {
    const root = project()
    const list = await app().request(`/harness/v1/files/list?${query(root)}&path=src`)
    const listed = (await list.json()) as { location: unknown; data: Array<{ name: string }> }
    expect(listed.location).toEqual({ directory: root })
    expect(listed.data.map((entry) => entry.name)).toEqual(['note.txt'])

    const read = await app().request(`/harness/v1/files/read?${query(root)}&path=src/note.txt`)
    expect(read.status).toBe(200)
    expect(JSON.stringify(await read.json())).toContain('hello')
  })

  it('accepts the nested location query form', async () => {
    const root = project()
    const response = await app().request(
      `/harness/v1/files/list?${encodeURIComponent('location[directory]')}=${encodeURIComponent(root)}`
    )
    expect(response.status).toBe(200)
  })

  it('requires a directory and a valid diff mode', async () => {
    const root = project()
    for (const path of ['files/find', 'files/list', 'files/read', 'vcs', 'vcs/status', 'git/log']) {
      const response = await app().request(`/harness/v1/${path}`)
      expect(response.status, path).toBe(400)
    }
    const diff = await app().request(`/harness/v1/vcs/diff?${query(root)}&mode=sideways`)
    expect(diff.status).toBe(400)
    expect((await diff.json()).error.message).toBe('A valid VCS diff mode is required')
  })

  it('uses the resolver for every directory when one is given', async () => {
    const root = project()
    const seen: string[] = []
    const strict = app({
      resolveDirectory: (c) => {
        const requested = directoryQuery(c)
        seen.push(requested)
        if (requested !== 'alias') throw new AdapterError(400, 'invalid_request', 'Not allowed')
        return root
      },
    })
    const location = await strict.request('/harness/v1/locations?directory=alias')
    expect(await location.json()).toEqual({
      directory: 'alias',
      harnessProject: { id: root, directory: root, canonical: root },
    })
    const list = await strict.request('/harness/v1/files/list?directory=alias&path=src')
    expect(((await list.json()) as { location: unknown }).location).toEqual({ directory: root })
    const refused = await strict.request(`/harness/v1/vcs?${query(root)}`)
    expect(refused.status).toBe(400)
    expect(seen).toEqual(['alias', 'alias', root])
  })
})

describe('list queries', () => {
  it('reads only the thread filters that are present and valid', async () => {
    const response = await app().request(
      '/thread-query?project=p&directory=/d&search=s&limit=5&order=desc&cursor=c&parentID=t&archived=true&subpath=x'
    )
    expect(await response.json()).toEqual({
      project: 'p',
      directory: '/d',
      search: 's',
      limit: 5,
      order: 'desc',
      cursor: 'c',
      parentID: 't',
      archived: true,
      subpath: 'x',
    })
    const loose = await app().request('/thread-query?limit=many&order=sideways&archived=maybe')
    expect(await loose.json()).toEqual({})
  })

  it('reads the message filters', async () => {
    const response = await app().request('/message-query?order=asc&limit=2&cursor=c&type=user')
    expect(await response.json()).toEqual({ order: 'asc', limit: 2, cursor: 'c', type: 'user' })
  })

  it('prefers the plain directory over the nested form', async () => {
    const response = await app().request(
      `/directory-query?directory=a&${encodeURIComponent('location[directory]')}=b`
    )
    expect(await response.json()).toEqual({ directory: 'a' })
    expect(await (await app().request('/directory-query')).json()).toEqual({ directory: '' })
  })
})
