import { tmpdir } from 'node:os'
import { Hono } from 'hono'
import {
  AdapterError,
  jsonBody,
  registerArtifactRoutes,
  type AdapterInfo,
  type AdapterProbe,
} from '@clara/adapter-runtime'
import type { ClaraModelRef } from '@clara/api-contract'
import { Catalog } from './catalog.ts'
import { directory, registerHostRoutes } from './host-routes.ts'
import type { ModeSelection } from './modes.ts'
import type { Runtime } from './runtime.ts'
import { canonical, requireDirectory } from './threads.ts'
import { turnMessages } from './transcript.ts'

export const capabilities = {
  projects: { list: true, update: false, archive: false, unarchive: false, delete: false },
  threads: {
    list: true,
    create: true,
    update: true,
    view: true,
    fork: true,
    prompt: true,
    synthetic: true,
    interrupt: true,
    compact: true,
    context: true,
    model: true,
    mode: true,
  },
  messages: true,
  forms: true,
  inbox: true,
  permissions: true,
  catalog: { agents: false, models: true, providers: true, skills: true },
  files: { find: true, list: true, read: true, artifacts: true },
  directories: { list: true, create: true },
  vcs: true,
  git: true,
  events: true,
  maintenance: { update: true },
  host: { metrics: true },
  usage: true,
  todos: false,
}

export function createApp(
  runtime: Runtime,
  info: AdapterInfo,
  probe: () => Promise<AdapterProbe>
): Hono {
  const { threads, events } = runtime
  const catalog = new Catalog(runtime.rpc)
  const app = new Hono().basePath('/harness/v1')
  app.get('/info', (c) => c.json(info))
  app.get('/health', async (c) => c.json(await probe()))
  app.get('/harness/info', async (c) =>
    c.json({
      version: (await probe()).version ?? 'unknown',
      pid: process.pid,
      urls: [],
      paths: { tmp: tmpdir() },
      capabilities: { persistentPty: false },
    })
  )

  app.get('/projects', async (c) =>
    c.json(await threads.projects(c.req.query('archived') === 'true'))
  )
  app.get('/threads', async (c) => c.json(await threads.list(c.req.query())))
  app.post('/threads', async (c) => c.json(await threads.create(await jsonBody(c))))
  app.get('/threads/active', (c) => c.json(runtime.active()))
  app.get('/threads/:threadID', async (c) => c.json(await threads.get(c.req.param('threadID'))))
  app.patch('/threads/:threadID', async (c) => {
    await threads.update(c.req.param('threadID'), await jsonBody(c))
    return c.body(null, 204)
  })
  app.post('/threads/:threadID/view', (c) => c.body(null, 204))
  app.post('/threads/:threadID/fork', async (c) => {
    const { before } = await jsonBody<{ before?: string }>(c)
    return c.json(await threads.fork(c.req.param('threadID'), before))
  })
  app.get('/threads/:threadID/context', async (c) =>
    c.json(await threads.context(c.req.param('threadID')))
  )
  app.get('/threads/:threadID/messages', async (c) =>
    c.json(await threads.messages(c.req.param('threadID'), c.req.query()))
  )
  app.post('/threads/:threadID/prompt', async (c) =>
    c.json(await runtime.prompt(c.req.param('threadID'), await jsonBody(c)))
  )
  app.post('/threads/:threadID/synthetic', async (c) =>
    c.json(await runtime.synthetic(c.req.param('threadID'), await jsonBody(c)))
  )
  app.post('/threads/:threadID/interrupt', async (c) =>
    c.json(await runtime.interrupt(c.req.param('threadID')))
  )
  app.post('/threads/:threadID/compact', async (c) =>
    c.json(await runtime.compact(c.req.param('threadID')))
  )
  app.get('/threads/:threadID/modes', async (c) => {
    const id = c.req.param('threadID')
    await threads.read(id)
    return c.json(runtime.modes.list(id))
  })
  app.post('/threads/:threadID/mode', async (c) =>
    c.json(await runtime.setMode(c.req.param('threadID'), await jsonBody<ModeSelection>(c)))
  )
  app.post('/threads/:threadID/model', async (c) => {
    const threadID = c.req.param('threadID')
    const { model } = await jsonBody<{ model?: ClaraModelRef }>(c)
    if (model?.providerID !== 'codex' || !model.id)
      throw new AdapterError(400, 'invalid_request', 'A Codex model is required')
    const thread = await threads.read(threadID)
    const available = (await catalog.models(thread.cwd)).data.find(({ id }) => id === model.id)
    if (
      !available ||
      (model.variant && !available.variants.some(({ id }) => id === model.variant))
    ) {
      throw new AdapterError(
        400,
        'invalid_request',
        'Codex does not offer the selected model or effort'
      )
    }
    threads.select(threadID, model)
    return c.body(null, 204)
  })

  app.get('/threads/:threadID/inbox', (c) => c.json(runtime.inbox(c.req.param('threadID'))))
  app.delete('/threads/:threadID/inbox/:inboxID', (c) => {
    runtime.cancelInbox(c.req.param('threadID'), c.req.param('inboxID'))
    return c.body(null, 204)
  })
  app.get('/permissions', (c) => {
    const path = directory(c)
    return c.json({
      location: { directory: path },
      data: runtime.permissions(path ? canonical(path) : undefined),
    })
  })
  app.post('/threads/:threadID/permissions/:requestID/reply', async (c) => {
    const { decision } = await jsonBody<{ decision: 'once' | 'always' | 'reject' }>(c)
    runtime.replyPermission(c.req.param('threadID'), c.req.param('requestID'), decision)
    return c.body(null, 204)
  })
  app.get('/threads/:threadID/forms', (c) => c.json(runtime.forms(c.req.param('threadID'))))
  app.post('/threads/:threadID/forms/:formID/reply', async (c) => {
    const { answer } = await jsonBody<{ answer: NonNullable<Parameters<Runtime['replyForm']>[2]> }>(
      c
    )
    if (!answer || typeof answer !== 'object' || Array.isArray(answer))
      throw new AdapterError(400, 'invalid_request', 'Answers are required')
    runtime.replyForm(c.req.param('threadID'), c.req.param('formID'), answer)
    return c.body(null, 204)
  })
  app.delete('/threads/:threadID/forms/:formID', (c) => {
    runtime.replyForm(c.req.param('threadID'), c.req.param('formID'))
    return c.body(null, 204)
  })
  app.get('/models', async (c) => c.json(await catalog.models(directory(c))))
  app.get('/providers', (c) => c.json(catalog.providers(directory(c))))
  app.get('/skills', async (c) => c.json(await catalog.skills(requireDirectory(directory(c)))))
  app.get('/usage', async (c) => c.json({ data: await catalog.usage() }))
  app.get('/events', (c) => events.stream(c))

  // Shared adapter routes already include the protocol prefix.
  const root = new Hono()
  root.route('/', app)
  registerHostRoutes(root)
  registerArtifactRoutes(root, async (threadID) => {
    const thread = await threads.read(threadID, true)
    const messages = thread.turns.flatMap((turn) =>
      turnMessages(turn, threads.model(thread), thread.updatedAt * 1000, runtime.provenance)
    )
    const worktree = threads.telemetry.worktree(threadID, thread.cwd)
    return { messages, directory: thread.cwd, ...(worktree ? { worktree } : {}) }
  })
  root.onError((cause, c) => {
    if (cause instanceof AdapterError) {
      return c.json(
        { error: { code: cause.code, message: cause.message, details: cause.details } },
        cause.status as 400
      )
    }
    return c.json({ error: { code: 'codex_error', message: cause.message } }, 500)
  })
  return root
}
