import { realpathSync } from 'node:fs'
import type { Context, Hono } from 'hono'
import { AdapterError } from './errors.ts'
import { createHostDirectory, listHostDirectories } from './directories.ts'
import { findFiles, listDirectory, readTextFile } from './files.ts'
import { gitLog, repositoryInfo, vcsBase, vcsDiff, vcsInfo, vcsStatus, vcsSummary } from './git.ts'
import { booleanQuery, jsonBody, numberQuery } from './http.ts'

export type ThreadListInput = {
  project?: string
  directory?: string
  search?: string
  limit?: number
  order?: 'asc' | 'desc'
  cursor?: string
  parentID?: string
  archived?: boolean
  subpath?: string
}

export type MessageListInput = {
  order?: 'asc' | 'desc'
  limit?: number
  cursor?: string
  type?: string
}

/** The directory a request names, or an empty string. */
export function directoryQuery(c: Context): string {
  return c.req.query('directory') ?? c.req.query('location[directory]') ?? ''
}

function requiredDirectoryQuery(c: Context): string {
  const value = directoryQuery(c)
  if (!value) throw new AdapterError(400, 'invalid_request', 'A directory is required')
  return value
}

export function threadListQuery(c: Context): ThreadListInput {
  const order = c.req.query('order')
  return {
    ...(c.req.query('project') ? { project: c.req.query('project') } : {}),
    ...(c.req.query('directory') ? { directory: c.req.query('directory') } : {}),
    ...(c.req.query('search') ? { search: c.req.query('search') } : {}),
    ...(numberQuery(c, 'limit') !== undefined ? { limit: numberQuery(c, 'limit') } : {}),
    ...(order === 'asc' || order === 'desc' ? { order } : {}),
    ...(c.req.query('cursor') ? { cursor: c.req.query('cursor') } : {}),
    ...(c.req.query('parentID') ? { parentID: c.req.query('parentID') } : {}),
    ...(booleanQuery(c, 'archived') !== undefined ? { archived: booleanQuery(c, 'archived') } : {}),
    ...(c.req.query('subpath') ? { subpath: c.req.query('subpath') } : {}),
  }
}

export function messageListQuery(c: Context): MessageListInput {
  const order = c.req.query('order')
  return {
    ...(order === 'asc' || order === 'desc' ? { order } : {}),
    ...(numberQuery(c, 'limit') !== undefined ? { limit: numberQuery(c, 'limit') } : {}),
    ...(c.req.query('cursor') ? { cursor: c.req.query('cursor') } : {}),
    ...(c.req.query('type') ? { type: c.req.query('type') } : {}),
  }
}

function canonicalDirectory(requested: string): string {
  if (!requested) throw new AdapterError(400, 'invalid_request', 'A directory is required')
  try {
    return realpathSync(requested)
  } catch {
    throw new AdapterError(
      404,
      'LocationNotFoundError',
      `The directory ${requested} does not exist on the harness machine`,
      { directory: requested }
    )
  }
}

export type HostRouteOptions = {
  /**
   * Resolve and validate the directory a request names. The default takes the
   * query value as it is and only requires that one is given.
   */
  resolveDirectory?: (c: Context) => string
}

/**
 * The harness-neutral routes every adapter serves from its own machine: the
 * location, files, host directories, and Git state of a directory.
 */
export function registerHostRoutes(app: Hono, options: HostRouteOptions = {}): void {
  const resolve = options.resolveDirectory
  const requiredDirectory = resolve ?? requiredDirectoryQuery

  app.get('/harness/v1/locations', async (c) => {
    const canonical = resolve ? resolve(c) : canonicalDirectory(directoryQuery(c))
    const repository = await repositoryInfo(canonical)
    return c.json({
      directory: directoryQuery(c),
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
    c.json(await gitLog(requiredDirectory(c), { base: c.req.query('base') ?? '' }))
  )
}
