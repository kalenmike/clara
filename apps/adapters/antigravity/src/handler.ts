import { tmpdir } from 'node:os'
import { Hono } from 'hono'
import {
  booleanQuery,
  jsonBody,
  registerArtifactRoutes,
  directoryQuery,
  messageListQuery,
  registerHostRoutes,
  threadListQuery,
} from '@clara/adapter-runtime'
import type { AdapterInfo, AdapterProbe } from '@clara/adapter-runtime'
import type { ClaraFormValue, ClaraModelRef } from '@clara/api-contract'
import { AdapterError, toAntigravityError } from './errors.ts'
import type { EventBus } from '@clara/adapter-runtime'
import type { CatalogService } from './catalog.ts'
import type { AntigravityRuntime } from './runtime.ts'
import type { CreateThreadInput, ThreadService, UpdateThreadInput } from './threads.ts'

export type AdapterContext = {
  threads: ThreadService
  runtime: AntigravityRuntime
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
    c.json(await context.threads.list(threadListQuery(c)))
  )
  app.post('/harness/v1/threads', async (c) =>
    c.json(await context.threads.create(await jsonBody<CreateThreadInput>(c)))
  )
  app.get('/harness/v1/threads/active', (c) => c.json(context.runtime.activeThreads()))

  app.get('/harness/v1/threads/:threadID', async (c) =>
    c.json(await context.threads.get(c.req.param('threadID')))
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
    return c.json(await context.threads.fork(c.req.param('threadID'), body.before))
  })
  app.post('/harness/v1/threads/:threadID/move', () => {
    throw new AdapterError(
      400,
      'unsupported',
      'Antigravity binds a thread to its working directory; start a new one there instead'
    )
  })
  app.post('/harness/v1/threads/:threadID/view', (c) => c.body(null, 204))

  app.get('/harness/v1/threads/:threadID/messages', async (c) =>
    c.json(await context.threads.messages(c.req.param('threadID'), messageListQuery(c)))
  )

  registerArtifactRoutes(app, (threadID) => context.threads.artifacts(threadID))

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
    c.json(context.runtime.interrupt(c.req.param('threadID')))
  )
  app.post('/harness/v1/threads/:threadID/compact', async (c) => {
    const body = await jsonBody<{ delivery?: 'steer' | 'queue'; customInstructions?: string }>(c)
    return c.json(await context.runtime.compact(c.req.param('threadID'), body))
  })
  app.post('/harness/v1/threads/:threadID/agent', () => {
    throw new AdapterError(400, 'unsupported', 'Antigravity runs a single built-in agent')
  })
  app.get('/harness/v1/threads/:threadID/modes', async (c) =>
    c.json(await context.runtime.modes(c.req.param('threadID')))
  )
  app.post('/harness/v1/threads/:threadID/mode', async (c) => {
    const body = await jsonBody<{ mode?: 'plan' | 'act'; optionID?: string }>(c)
    if (!body.mode && !body.optionID) {
      throw new AdapterError(400, 'invalid_request', 'A mode or option is required')
    }
    return c.json(await context.runtime.setMode(c.req.param('threadID'), body))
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
    context.runtime.replyPermission(
      c.req.param('threadID'),
      c.req.param('requestID'),
      body.decision
    )
    return c.body(null, 204)
  })
  app.get('/harness/v1/threads/:threadID/inbox', (c) =>
    c.json(context.runtime.inbox(c.req.param('threadID')))
  )
  app.delete('/harness/v1/threads/:threadID/inbox/:inboxID', async (c) => {
    context.runtime.cancelInbox(c.req.param('threadID'), c.req.param('inboxID'))
    return c.body(null, 204)
  })

  app.get('/harness/v1/threads/:threadID/context', (c) => c.json([]))
  app.get('/harness/v1/threads/:threadID/forms', (c) =>
    c.json(context.runtime.forms(c.req.param('threadID')))
  )
  app.post('/harness/v1/threads/:threadID/forms/:formID/reply', async (c) => {
    const body = await jsonBody<{ answer?: Record<string, ClaraFormValue> }>(c)
    if (!body.answer) throw new AdapterError(400, 'invalid_request', 'Answers are required')
    context.runtime.replyForm(c.req.param('threadID'), c.req.param('formID'), body.answer)
    return c.body(null, 204)
  })
  app.delete('/harness/v1/threads/:threadID/forms/:formID', async (c) => {
    context.runtime.cancelForm(c.req.param('threadID'), c.req.param('formID'))
    return c.body(null, 204)
  })
  app.get('/harness/v1/permissions', (c) =>
    c.json({
      location: { directory: directoryQuery(c) },
      data: context.runtime.permissions(directoryQuery(c) || undefined),
    })
  )

  app.get('/harness/v1/agents', (c) => c.json(context.catalog.agents(directoryQuery(c))))
  app.get('/harness/v1/models', async (c) =>
    c.json(await context.catalog.models(directoryQuery(c)))
  )
  app.get('/harness/v1/providers', async (c) =>
    c.json(context.catalog.providers(directoryQuery(c)))
  )
  app.get('/harness/v1/commands', async (c) =>
    c.json(await context.catalog.commands(directoryQuery(c)))
  )
  app.get('/harness/v1/skills', async (c) =>
    c.json(await context.catalog.skills(directoryQuery(c)))
  )
  app.get('/harness/v1/usage', async (c) => c.json({ data: await context.catalog.planUsage() }))
  app.get('/harness/v1/references', (c) => c.json(context.catalog.references(directoryQuery(c))))

  registerHostRoutes(app)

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
    const mapped = toAntigravityError(error)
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
