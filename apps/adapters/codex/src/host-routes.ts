import type { Context, Hono } from 'hono'
import {
  AdapterError,
  createHostDirectory,
  findFiles,
  gitLog,
  jsonBody,
  listDirectory,
  listHostDirectories,
  numberQuery,
  readTextFile,
  repositoryInfo,
  vcsBase,
  vcsDiff,
  vcsInfo,
  vcsStatus,
  vcsSummary,
} from '@clara/adapter-runtime'
import { requireDirectory } from './threads.ts'

export function directory(c: Context): string {
  return c.req.query('directory') ?? c.req.query('location[directory]') ?? ''
}

function requiredDirectory(c: Context): string {
  return requireDirectory(directory(c))
}

export function registerHostRoutes(app: Hono): void {
  app.get('/harness/v1/locations', async (c) => {
    const canonical = requiredDirectory(c)
    const repository = await repositoryInfo(canonical)
    return c.json({
      directory: directory(c),
      ...(repository ? { repository } : {}),
      harnessProject: { id: canonical, directory: canonical, canonical },
    })
  })
  app.get('/harness/v1/files/find', (c) => {
    const location = requiredDirectory(c)
    const type = c.req.query('type')
    return c.json({
      location: { directory: location },
      data: findFiles({
        directory: location,
        query: c.req.query('query') ?? '',
        ...(type === 'file' || type === 'directory' ? { type } : {}),
        ...(numberQuery(c, 'limit') !== undefined ? { limit: numberQuery(c, 'limit') } : {}),
      }),
    })
  })

  app.get('/harness/v1/files/list', (c) => {
    const location = requiredDirectory(c)
    const path = c.req.query('path')
    const { entries, truncated } = listDirectory({
      directory: location,
      ...(path ? { path } : {}),
    })
    return c.json({ location: { directory: location }, data: entries, truncated })
  })

  app.get('/harness/v1/files/read', (c) => {
    const location = requiredDirectory(c)
    return c.json({
      location: { directory: location },
      data: readTextFile({ directory: location, path: c.req.query('path') ?? '' }),
    })
  })

  app.get('/harness/v1/directories', (c) => {
    const path = c.req.query('path')
    return c.json(listHostDirectories(path ? { path } : {}))
  })

  app.post('/harness/v1/directories', async (c) => {
    const body = await jsonBody<{ parent?: string; path?: string }>(c)
    return c.json(createHostDirectory({ parent: body.parent ?? '', path: body.path ?? '' }))
  })

  app.get('/harness/v1/vcs', async (c) => c.json(await vcsInfo(requiredDirectory(c))))
  app.get('/harness/v1/vcs/base', async (c) => c.json(await vcsBase(requiredDirectory(c))))
  app.get('/harness/v1/vcs/status', async (c) => c.json(await vcsStatus(requiredDirectory(c))))
  app.get('/harness/v1/vcs/summary', async (c) => c.json(await vcsSummary(requiredDirectory(c))))
  app.get('/harness/v1/vcs/diff', async (c) => {
    const mode = c.req.query('mode')
    if (mode !== 'working' && mode !== 'branch' && mode !== 'committed') {
      throw new AdapterError(400, 'invalid_request', 'A valid VCS diff mode is required')
    }
    return c.json(
      await vcsDiff(requiredDirectory(c), {
        mode,
        ...(c.req.query('base') ? { base: c.req.query('base') } : {}),
        ...(numberQuery(c, 'context') !== undefined ? { context: numberQuery(c, 'context') } : {}),
      })
    )
  })

  app.get('/harness/v1/git/log', async (c) =>
    c.json(
      await gitLog(requiredDirectory(c), {
        base: c.req.query('base') ?? '',
      })
    )
  )
}
