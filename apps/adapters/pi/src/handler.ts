import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Hono, type Context } from 'hono'
import {
  booleanQuery,
  createHostDirectory,
  findFiles,
  gitLog,
  jsonBody,
  listDirectory,
  listHostDirectories,
  numberQuery,
  readTextFile,
  vcsBase,
  vcsDiff,
  vcsInfo,
  vcsStatus,
  vcsSummary,
  worktrees,
} from '@clara/adapter-runtime'
import type { AdapterInfo, AdapterProbe } from '@clara/adapter-runtime'
import type { ClaraFormValue, ClaraModelRef } from '@clara/api-contract'
import { AdapterError, toPiError } from './errors.ts'
import type { EventBus } from './events.ts'
import type { CatalogService } from './catalog.ts'
import type { PiRuntime } from './runtime.ts'
import type {
  CreateThreadInput,
  MessageListInput,
  ThreadListInput,
  ThreadService,
  UpdateThreadInput,
} from './threads.ts'

export type AdapterContext = {
  threads: ThreadService
  runtime: PiRuntime
  catalog: CatalogService
  info: AdapterInfo
  events: EventBus
  probe: () => Promise<AdapterProbe>
}

export function createAdapterApp(context: AdapterContext): Hono {
  const app = new Hono()

  app.get('/harness/v1/info', (c) =>
    c.json({
      protocol: context.info.protocol,
      adapter: context.info.adapter,
      harness: context.info.harness,
      capabilities: context.info.capabilities,
    })
  )

  app.get('/harness/v1/health', async (c) => c.json(await context.probe()))

  app.get('/harness/v1/harness/info', async (c) => {
    const probe = await context.probe()
    return c.json({
      version: probe.version ?? 'unknown',
      pid: process.pid,
      urls: [],
      paths: { tmp: tmpdir() },
      capabilities: { persistentPty: false },
    })
  })

  app.get('/harness/v1/locations', (c) => c.json(location(c)))

  app.get('/harness/v1/projects', async (c) =>
    c.json(await context.threads.projects(booleanQuery(c, 'archived') ?? false))
  )
  app.patch('/harness/v1/projects/:projectID', async (c) => {
    const projects = await context.threads.projects(false)
    const project = projects.find((item) => item.id === c.req.param('projectID'))
    if (!project) {
      throw new AdapterError(404, 'ProjectNotFoundError', 'That project was not found')
    }
    return c.json(project)
  })
  app.post('/harness/v1/projects/:projectID/archive', (c) => c.json({ affected: 0 }))
  app.post('/harness/v1/projects/:projectID/unarchive', (c) => c.json({ affected: 0 }))
  app.delete('/harness/v1/projects/:projectID', (c) => c.json({ affected: 0 }))

  app.get('/harness/v1/threads', async (c) =>
    c.json(await context.threads.list(threadListInput(c)))
  )
  app.post('/harness/v1/threads', async (c) =>
    c.json(await context.threads.create(await jsonBody<CreateThreadInput>(c)))
  )
  app.get('/harness/v1/threads/active', (c) => c.json(context.runtime.activeThreads()))

  app.get('/harness/v1/threads/:threadID', async (c) =>
    c.json(
      await context.threads.get(
        c.req.param('threadID'),
        c.req.query('directory') ?? c.req.query('location[directory]')
      )
    )
  )
  app.patch('/harness/v1/threads/:threadID', async (c) => {
    await context.threads.update(c.req.param('threadID'), await jsonBody<UpdateThreadInput>(c))
    return c.body(null, 204)
  })
  app.delete('/harness/v1/threads/:threadID', async (c) => {
    await context.threads.remove(c.req.param('threadID'))
    return c.body(null, 204)
  })
  app.post('/harness/v1/threads/:threadID/fork', async (c) => {
    const body = await jsonBody<{ before?: string }>(c)
    return c.json(await context.runtime.fork(c.req.param('threadID'), body.before))
  })
  app.post('/harness/v1/threads/:threadID/move', () => {
    throw new AdapterError(
      400,
      'unsupported',
      'Pi binds a thread to its working directory; fork it into the new directory instead'
    )
  })
  app.post('/harness/v1/threads/:threadID/view', (c) => c.body(null, 204))

  app.get('/harness/v1/threads/:threadID/messages', async (c) =>
    c.json(await context.threads.messages(c.req.param('threadID'), messageListInput(c)))
  )

  app.post('/harness/v1/threads/:threadID/prompt', async (c) => {
    const body = await jsonBody<PromptBody>(c)
    return c.json(await context.runtime.prompt(c.req.param('threadID'), body))
  })
  app.post('/harness/v1/threads/:threadID/synthetic', async (c) => {
    const body = await jsonBody<SyntheticBody>(c)
    return c.json(await context.runtime.synthetic(c.req.param('threadID'), body))
  })
  app.post('/harness/v1/threads/:threadID/command', async (c) => {
    const body = await jsonBody<CommandBody>(c)
    await context.runtime.command(c.req.param('threadID'), body)
    return c.body(null, 204)
  })
  app.post('/harness/v1/threads/:threadID/interrupt', async (c) =>
    c.json(await context.runtime.interrupt(c.req.param('threadID')))
  )
  app.post('/harness/v1/threads/:threadID/compact', async (c) => {
    const body = await jsonBody<{ delivery?: 'steer' | 'queue'; customInstructions?: string }>(c)
    return c.json(await context.runtime.compact(c.req.param('threadID'), body))
  })
  app.post('/harness/v1/threads/:threadID/agent', async (c) => {
    const body = await jsonBody<{ agent?: string }>(c)
    if (!body.agent) throw new AdapterError(400, 'invalid_request', 'An agent is required')
    await context.runtime.setAgent(c.req.param('threadID'), body.agent)
    return c.body(null, 204)
  })
  app.get('/harness/v1/threads/:threadID/modes', (c) =>
    c.json({
      current: { kind: 'act', label: 'Act', planAvailable: false },
      options: [],
    })
  )
  app.post('/harness/v1/threads/:threadID/mode', () => {
    throw new AdapterError(400, 'unsupported', 'Pi has no plan or selectable mode')
  })

  app.post('/harness/v1/threads/:threadID/model', async (c) => {
    const body = await jsonBody<{ model?: ClaraModelRef }>(c)
    if (!body.model) throw new AdapterError(400, 'invalid_request', 'A model is required')
    await context.runtime.setModel(c.req.param('threadID'), body.model)
    return c.body(null, 204)
  })
  app.post('/harness/v1/threads/:threadID/permissions/:requestID/reply', async (c) => {
    const body = await jsonBody<{
      decision?: 'once' | 'always' | 'reject'
      message?: string
    }>(c)
    if (!body.decision) throw new AdapterError(400, 'invalid_request', 'A decision is required')
    await context.runtime.replyPermission(
      c.req.param('threadID'),
      c.req.param('requestID'),
      body.decision,
      body.message
    )
    return c.body(null, 204)
  })
  app.get('/harness/v1/threads/:threadID/inbox', (c) =>
    c.json(context.runtime.inbox(c.req.param('threadID')))
  )
  app.delete('/harness/v1/threads/:threadID/inbox/:inboxID', async (c) => {
    await context.runtime.cancelInbox(c.req.param('threadID'), c.req.param('inboxID'))
    return c.body(null, 204)
  })

  app.get('/harness/v1/threads/:threadID/context', (c) => c.json([]))
  app.get('/harness/v1/threads/:threadID/forms', (c) =>
    c.json(context.runtime.forms(c.req.param('threadID')))
  )
  app.post('/harness/v1/threads/:threadID/forms/:formID/reply', async (c) => {
    const body = await jsonBody<{ answer?: Record<string, ClaraFormValue> }>(c)
    if (!body.answer) throw new AdapterError(400, 'invalid_request', 'Answers are required')
    await context.runtime.replyForm(c.req.param('threadID'), c.req.param('formID'), body.answer)
    return c.body(null, 204)
  })
  app.delete('/harness/v1/threads/:threadID/forms/:formID', async (c) => {
    await context.runtime.cancelForm(c.req.param('threadID'), c.req.param('formID'))
    return c.body(null, 204)
  })
  app.get('/harness/v1/permissions', (c) =>
    c.json({
      location: { directory: directory(c) },
      data: context.runtime.permissions(directory(c) || undefined),
    })
  )

  app.get('/harness/v1/agents', (c) => c.json(context.catalog.agents(directory(c))))
  app.get('/harness/v1/models', async (c) =>
    c.json(await context.catalog.models(directory(c) || process.cwd(), directory(c)))
  )
  app.get('/harness/v1/providers', async (c) =>
    c.json(await context.catalog.providers(directory(c) || process.cwd(), directory(c)))
  )
  app.get('/harness/v1/commands', async (c) =>
    c.json(await context.catalog.commands(directory(c) || process.cwd(), directory(c)))
  )
  app.get('/harness/v1/skills', async (c) =>
    c.json(await context.catalog.skills(directory(c) || process.cwd(), directory(c)))
  )
  app.get('/harness/v1/references', (c) => c.json(context.catalog.references(directory(c))))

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

  app.get('/harness/v1/worktrees', async (c) => c.json(await worktrees(requiredDirectory(c))))
  app.post('/harness/v1/worktrees/refresh', (c) => c.body(null, 204))

  app.get('/harness/v1/git/log', async (c) =>
    c.json(
      await gitLog(requiredDirectory(c), {
        since: Number(c.req.query('since')),
        ...(c.req.query('until') ? { until: Number(c.req.query('until')) } : {}),
      })
    )
  )

  app.get('/harness/v1/events', (c) => context.events.stream(c.req.raw.signal))

  app.onError((error, c) => {
    if (error instanceof AdapterError) {
      return c.json(
        {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details === undefined ? {} : { details: error.details }),
          },
        },
        error.status as 400
      )
    }
    const mapped = toPiError(error)
    return c.json(
      {
        error: {
          code: mapped.code,
          message: mapped.message,
          ...(mapped.details === undefined ? {} : { details: mapped.details }),
        },
      },
      mapped.status as 400
    )
  })
  return app
}

type PromptBody = {
  text: string
  files?: unknown[]
  agents?: unknown[]
  skills?: unknown[]
  delivery?: 'steer' | 'queue'
  resume?: boolean
}

type SyntheticBody = {
  text: string
  description?: string
  delivery?: 'steer' | 'queue'
}

type CommandBody = {
  name: string
  text?: string
  files?: unknown[]
  delivery?: 'steer' | 'queue'
}

function directory(c: Context): string {
  return c.req.query('directory') ?? c.req.query('location[directory]') ?? ''
}

function requiredDirectory(c: Context): string {
  const value = directory(c)
  if (!value) throw new AdapterError(400, 'invalid_request', 'A directory is required')
  return value
}

function threadListInput(c: Context): ThreadListInput {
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

function messageListInput(c: Context): MessageListInput {
  const order = c.req.query('order')
  return {
    ...(order === 'asc' || order === 'desc' ? { order } : {}),
    ...(numberQuery(c, 'limit') !== undefined ? { limit: numberQuery(c, 'limit') } : {}),
    ...(c.req.query('cursor') ? { cursor: c.req.query('cursor') } : {}),
    ...(c.req.query('type') ? { type: c.req.query('type') } : {}),
  }
}

function location(c: Context) {
  const requested = directory(c)
  if (!requested) throw new AdapterError(400, 'invalid_request', 'A directory is required')
  let canonical: string
  try {
    canonical = realpathSync(requested)
  } catch {
    throw new AdapterError(
      404,
      'LocationNotFoundError',
      `The directory ${requested} does not exist on the harness machine`,
      { directory: requested }
    )
  }
  return {
    directory: requested,
    harnessProject: {
      id: canonical,
      directory: canonical,
      canonical,
    },
  }
}
