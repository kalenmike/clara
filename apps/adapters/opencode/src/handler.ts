import type {
  ClaraThreadMode,
  ClaraVcsBase,
  ClaraVcsBranch,
  ClaraVcsSummaryOutput,
} from '@clara/api-contract'
import { Hono, type Context } from 'hono'
import {
  AdapterError as RuntimeAdapterError,
  booleanQuery,
  createHostDirectory,
  jsonBody,
  listDirectory,
  listHostDirectories,
  numberQuery,
  readTextFile,
  registerArtifactRoutes,
  threadWorktree,
  ThreadWorktreeTracker,
  type AdapterInfo,
} from '@clara/adapter-runtime'
import type {
  FileFindInput,
  MessageListInput,
  PermissionReplyInput,
  ProjectUpdateInput,
  SessionCommandInput,
  SessionCompactInput,
  SessionCreateInput,
  SessionFormCancelInput,
  SessionFormReplyInput,
  SessionForkInput,
  SessionInterruptInput,
  SessionListInput,
  SessionMoveInput,
  SessionPromptInput,
  SessionSwitchAgentInput,
  SessionSwitchModelInput,
  SessionSyntheticInput,
  SessionUpdateInput,
  SessionViewInput,
  SessionInfo,
  VcsDiffInput,
} from '@opencode/client'
import { AdapterError } from './errors.ts'
import {
  loadAheadCount,
  loadBehindCount,
  loadGitLog,
  loadGitSummaryDetails,
  loadRepository,
  loadLocalBase,
  resolveBaseCommit,
} from './git.ts'
import {
  agentForMode,
  modeOptionsFor,
  planAvailableFor,
  threadModeFor,
  type ModeAgent,
} from './mode.ts'
import { type OpenCodeAccess, toAdapterError } from './opencode.ts'
import { loadArtifactSource } from './artifacts.ts'
import { retractMessage } from './retract.ts'
import { SubagentSessions, subagentOrigin, withUserStamp } from './origin.ts'
import { toGoPlanUsage } from './usage.ts'

export type AdapterContext = {
  opencode: OpenCodeAccess
  info: AdapterInfo
}

type LocationInput = { location?: { directory?: string } }

const KEEPALIVE_MS = 15_000

export function createAdapterApp(context: AdapterContext): Hono {
  const app = new Hono()
  const client = context.opencode
  const subagents = new SubagentSessions(client)
  const agentCache = new Map<string, { at: number; agents: ModeAgent[] }>()

  /** The mode catalog changes rarely; cache it per directory for a short time. */
  const agentsFor = async (directory?: string, signal?: AbortSignal): Promise<ModeAgent[]> => {
    const key = directory ?? ''
    const cached = agentCache.get(key)
    if (cached && Date.now() - cached.at < 30_000) return cached.agents
    try {
      const output = await client.client.agent.list(
        directory ? { location: { directory } } : {},
        signal ? { signal } : undefined
      )
      const agents = Array.isArray(output.data) ? (output.data as ModeAgent[]) : []
      agentCache.set(key, { at: Date.now(), agents })
      return agents
    } catch {
      // A thread still works without the catalog; treat Plan as unavailable.
      return []
    }
  }

  app.get('/harness/v1/info', (c) =>
    c.json({
      protocol: context.info.protocol,
      adapter: context.info.adapter,
      harness: context.info.harness,
      capabilities: context.info.capabilities,
    })
  )

  app.get('/harness/v1/health', async (c) => c.json(await client.probe(1_500, { start: true })))

  app.get('/harness/v1/harness/info', async (c) =>
    c.json(await run(c, () => client.client.server.info({ signal: c.req.raw.signal })))
  )

  app.get('/harness/v1/projects', async (c) =>
    c.json(
      await run(c, () =>
        client.client.project.list(
          {
            ...(booleanQuery(c, 'archived') !== undefined
              ? { archived: booleanQuery(c, 'archived') }
              : {}),
          },
          { signal: c.req.raw.signal }
        )
      )
    )
  )

  app.patch('/harness/v1/projects/:projectID', async (c) => {
    const body = await jsonBody<Omit<ProjectUpdateInput, 'projectID'>>(c)
    return c.json(
      await run(c, () =>
        client.client.project.update(
          { projectID: c.req.param('projectID'), ...body },
          { signal: c.req.raw.signal }
        )
      )
    )
  })

  /**
   * OpenCode has no project archive or delete endpoint, so the adapter maps
   * project-level operations onto every session in that project record. The
   * hub still owns the Clara container and only receives the affected count.
   */
  app.post('/harness/v1/projects/:projectID/archive', async (c) => {
    const projectID = c.req.param('projectID')
    const sessions = await run(c, () =>
      listProjectSessions(client, projectID, false, c.req.raw.signal)
    )
    const affected = await run(c, () => updateSessions(client, sessions, true, c.req.raw.signal))
    return c.json({ affected })
  })

  app.post('/harness/v1/projects/:projectID/unarchive', async (c) => {
    const projectID = c.req.param('projectID')
    const sessions = await run(c, () =>
      listProjectSessions(client, projectID, true, c.req.raw.signal)
    )
    const affected = await run(c, () => updateSessions(client, sessions, false, c.req.raw.signal))
    return c.json({ affected })
  })

  app.delete('/harness/v1/projects/:projectID', async (c) => {
    const projectID = c.req.param('projectID')
    const sessions = await run(c, () =>
      listProjectSessions(client, projectID, undefined, c.req.raw.signal)
    )
    const affected = await run(c, () => removeSessions(client, sessions, c.req.raw.signal))
    return c.json({ affected })
  })

  app.get('/harness/v1/locations', async (c) => {
    const location = await run(c, () =>
      client.client.location.get(locationInput(c), { signal: c.req.raw.signal })
    )
    const repository = await loadRepository(client, location.directory, c.req.raw.signal)
    return c.json({ ...toHarnessLocation(location), ...(repository ? { repository } : {}) })
  })

  app.get('/harness/v1/files/find', async (c) => {
    const type = fileType(c.req.query('type'))
    const input = {
      ...locationInput(c),
      query: c.req.query('query') ?? '',
      ...(type ? { type } : {}),
      ...(numberQuery(c, 'limit') !== undefined ? { limit: numberQuery(c, 'limit') } : {}),
    } satisfies FileFindInput
    return c.json(await run(c, () => client.client.file.find(input, { signal: c.req.raw.signal })))
  })

  app.get('/harness/v1/files/list', (c) => {
    const directory = requiredDirectory(c)
    const path = c.req.query('path')
    const { entries, truncated } = listDirectory({
      directory,
      ...(path ? { path } : {}),
    })
    return c.json({ location: { directory }, data: entries, truncated })
  })

  app.get('/harness/v1/files/read', (c) => {
    const directory = requiredDirectory(c)
    return c.json({
      location: { directory },
      data: readTextFile({ directory, path: c.req.query('path') ?? '' }),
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

  app.get('/harness/v1/vcs', async (c) =>
    c.json(
      await run(c, () => client.client.vcs.get(locationInput(c), { signal: c.req.raw.signal }))
    )
  )
  app.get('/harness/v1/vcs/base', async (c) =>
    c.json(await run(c, () => loadNormalizedVcsBase(client, locationInput(c), c.req.raw.signal)))
  )
  app.get('/harness/v1/vcs/status', async (c) =>
    c.json(
      await run(c, () => client.client.vcs.status(locationInput(c), { signal: c.req.raw.signal }))
    )
  )
  app.get('/harness/v1/vcs/diff', async (c) => {
    const mode = c.req.query('mode')
    if (mode !== 'working' && mode !== 'branch' && mode !== 'committed') {
      throw new AdapterError(400, 'invalid_request', 'A valid VCS diff mode is required')
    }
    const input = {
      ...locationInput(c),
      mode,
      ...(c.req.query('base') ? { base: c.req.query('base') } : {}),
      ...(numberQuery(c, 'context') !== undefined ? { context: numberQuery(c, 'context') } : {}),
    } satisfies VcsDiffInput
    return c.json(await run(c, () => client.client.vcs.diff(input, { signal: c.req.raw.signal })))
  })
  app.get('/harness/v1/vcs/summary', async (c) => {
    const directory = requiredDirectory(c)
    return c.json(await run(c, () => loadVcsSummary(client, directory, c.req.raw.signal)))
  })

  app.get('/harness/v1/threads', async (c) => {
    const input = threadListInput(c)
    const page = await run(c, () => client.client.session.list(input, { signal: c.req.raw.signal }))
    const agents = await agentsFor(input.directory, c.req.raw.signal)
    const planAvailable = planAvailableFor(agents)
    return c.json({
      ...page,
      data: page.data.map((thread) =>
        toHarnessThread(thread, threadModeFor(thread.agent, planAvailable, agents))
      ),
    })
  })
  app.post('/harness/v1/threads', async (c) => {
    const body = await jsonBody<SessionCreateInput & { mode?: 'plan' | 'act'; modeID?: string }>(c)
    const { mode, modeID, ...rest } = body
    const directory = body.location?.directory
    const agents = await agentsFor(directory, c.req.raw.signal)
    const planAvailable = planAvailableFor(agents)
    const requestedAgent = agentForMode(
      { ...(mode ? { mode } : {}), ...(modeID ? { optionID: modeID } : {}) },
      agents
    )
    const input = await withDefaultModel(
      client,
      requestedAgent ? { ...rest, agent: requestedAgent } : rest,
      c.req.raw.signal
    )
    const thread = await run(c, () =>
      client.client.session.create(input, {
        signal: c.req.raw.signal,
      })
    )
    return c.json(toHarnessThread(thread, threadModeFor(thread.agent, planAvailable, agents)))
  })
  app.get('/harness/v1/threads/active', async (c) =>
    c.json(await run(c, () => client.client.session.active({ signal: c.req.raw.signal })))
  )
  app.get('/harness/v1/threads/:threadID', async (c) => {
    const thread = await run(c, () =>
      client.client.session.get(
        { sessionID: c.req.param('threadID') },
        { signal: c.req.raw.signal }
      )
    )
    const agents = await agentsFor(thread.location?.directory, c.req.raw.signal)
    return c.json(
      toHarnessThread(thread, threadModeFor(thread.agent, planAvailableFor(agents), agents))
    )
  })
  app.patch('/harness/v1/threads/:threadID', async (c) => {
    const body = await jsonBody<Omit<SessionUpdateInput, 'sessionID'>>(c)
    await run(c, () =>
      client.client.session.update(
        { sessionID: c.req.param('threadID'), ...body },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })
  app.delete('/harness/v1/threads/:threadID', async (c) => {
    await run(c, () =>
      client.client.session.remove(
        { sessionID: c.req.param('threadID') },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.post('/harness/v1/threads/:threadID/fork', async (c) => {
    const body = await jsonBody<Omit<SessionForkInput, 'sessionID'>>(c)
    const thread = await run(c, () =>
      client.client.session.fork(
        { sessionID: c.req.param('threadID'), ...body },
        { signal: c.req.raw.signal }
      )
    )
    const agents = await agentsFor(thread.location?.directory, c.req.raw.signal)
    return c.json(
      toHarnessThread(thread, threadModeFor(thread.agent, planAvailableFor(agents), agents))
    )
  })

  app.post('/harness/v1/threads/:threadID/move', async (c) => {
    const body = await jsonBody<Omit<SessionMoveInput, 'sessionID'>>(c)
    await run(c, () =>
      client.client.session.move(
        { sessionID: c.req.param('threadID'), ...body },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.post('/harness/v1/threads/:threadID/view', async (c) => {
    const body = await jsonBody<Omit<SessionViewInput, 'sessionID'>>(c)
    await run(c, () =>
      client.client.session.view(
        { sessionID: c.req.param('threadID'), idle: body.idle },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.post('/harness/v1/threads/:threadID/prompt', async (c) => {
    const body = await jsonBody<Omit<SessionPromptInput, 'sessionID'>>(c)
    const inbox = await run(c, () =>
      client.client.session.prompt(
        { sessionID: c.req.param('threadID'), ...withUserStamp(body) },
        { signal: c.req.raw.signal }
      )
    )
    return c.json(toHarnessThreadRecord(inbox))
  })

  app.post('/harness/v1/threads/:threadID/synthetic', async (c) => {
    const body = await jsonBody<Omit<SessionSyntheticInput, 'sessionID'>>(c)
    const inbox = await run(c, () =>
      client.client.session.synthetic(
        { sessionID: c.req.param('threadID'), ...body },
        { signal: c.req.raw.signal }
      )
    )
    return c.json(toHarnessThreadRecord(inbox))
  })

  app.post('/harness/v1/threads/:threadID/command', async (c) => {
    const body = await jsonBody<Omit<SessionCommandInput, 'sessionID'>>(c)
    await run(c, () =>
      client.client.session.command(
        { sessionID: c.req.param('threadID'), ...body },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.post('/harness/v1/threads/:threadID/interrupt', async (c) => {
    const body = await jsonBody<Omit<SessionInterruptInput, 'sessionID'>>(c)
    return c.json(
      await run(c, () =>
        client.client.session.interrupt(
          { sessionID: c.req.param('threadID'), ...body },
          { signal: c.req.raw.signal }
        )
      )
    )
  })

  app.post('/harness/v1/threads/:threadID/retract', async (c) => {
    const body = await jsonBody<{ messageID: string; files?: boolean }>(c)
    return c.json(
      await run(c, () =>
        retractMessage(client, { sessionID: c.req.param('threadID'), ...body }, c.req.raw.signal)
      )
    )
  })

  app.delete('/harness/v1/threads/:threadID/retract', async (c) => {
    await run(c, () =>
      client.client.session.revert.clear(
        { sessionID: c.req.param('threadID') },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.post('/harness/v1/threads/:threadID/retract/commit', async (c) => {
    await run(c, () =>
      client.client.session.revert.commit(
        { sessionID: c.req.param('threadID') },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.post('/harness/v1/threads/:threadID/compact', async (c) => {
    const body = await jsonBody<Omit<SessionCompactInput, 'sessionID'>>(c)
    const inbox = await run(c, () =>
      client.client.session.compact(
        { sessionID: c.req.param('threadID'), ...body },
        { signal: c.req.raw.signal }
      )
    )
    return c.json(toHarnessThreadRecord(inbox))
  })

  app.post('/harness/v1/threads/:threadID/agent', async (c) => {
    const body = await jsonBody<Omit<SessionSwitchAgentInput, 'sessionID'>>(c)
    await run(c, () =>
      client.client.session.switchAgent(
        { sessionID: c.req.param('threadID'), ...body },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.get('/harness/v1/threads/:threadID/modes', async (c) => {
    const thread = await run(c, () =>
      client.client.session.get(
        { sessionID: c.req.param('threadID') },
        { signal: c.req.raw.signal }
      )
    )
    const agents = await agentsFor(thread.location?.directory, c.req.raw.signal)
    return c.json({
      current: threadModeFor(thread.agent, planAvailableFor(agents), agents),
      groupLabel: 'Agent',
      options: modeOptionsFor(agents),
    })
  })

  app.post('/harness/v1/threads/:threadID/mode', async (c) => {
    const body = await jsonBody<{ mode?: 'plan' | 'act'; optionID?: string }>(c)
    const thread = await run(c, () =>
      client.client.session.get(
        { sessionID: c.req.param('threadID') },
        { signal: c.req.raw.signal }
      )
    )
    const agents = await agentsFor(thread.location?.directory, c.req.raw.signal)
    const agent = agentForMode(body, agents)
    if (!agent) {
      throw new AdapterError(400, 'invalid_request', 'A mode or option is required')
    }
    await run(c, () =>
      client.client.session.switchAgent(
        { sessionID: c.req.param('threadID'), agent },
        { signal: c.req.raw.signal }
      )
    )
    return c.json(threadModeFor(agent, planAvailableFor(agents), agents))
  })

  app.post('/harness/v1/threads/:threadID/model', async (c) => {
    const body = await jsonBody<Omit<SessionSwitchModelInput, 'sessionID'>>(c)
    await run(c, () =>
      client.client.session.switchModel(
        { sessionID: c.req.param('threadID'), ...body },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.get('/harness/v1/threads/:threadID/messages', async (c) => {
    const input = messageListInput(c)
    const [page, subagent] = await Promise.all([
      run(c, () => client.client.message.list(input, { signal: c.req.raw.signal })),
      subagents.has(c.req.param('threadID'), c.req.raw.signal),
    ])
    if (!subagent) return c.json(page)
    return c.json({
      ...page,
      data: page.data.map((message) => ({ ...message, ...subagentOrigin(message) })),
    })
  })
  registerArtifactRoutes(app, (threadID, signal) =>
    loadArtifactSource(client, threadID, signal).catch((cause: unknown) => {
      throw toAdapterError(cause)
    })
  )
  app.get('/harness/v1/threads/:threadID/context', async (c) =>
    c.json(
      await run(c, () =>
        client.client.session.context(
          { sessionID: c.req.param('threadID') },
          { signal: c.req.raw.signal }
        )
      )
    )
  )
  app.get('/harness/v1/threads/:threadID/forms', async (c) =>
    c.json(
      await run(c, async () => {
        const forms = await client.client.session.form.list(
          { sessionID: c.req.param('threadID') },
          { signal: c.req.raw.signal }
        )
        return forms.map(toHarnessThreadRecord)
      })
    )
  )
  app.post('/harness/v1/threads/:threadID/forms/:formID/reply', async (c) => {
    const body = await jsonBody<Omit<SessionFormReplyInput, 'sessionID' | 'formID'>>(c)
    await run(c, () =>
      client.client.session.form.reply(
        {
          sessionID: c.req.param('threadID'),
          formID: c.req.param('formID'),
          ...body,
        },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })
  app.delete('/harness/v1/threads/:threadID/forms/:formID', async (c) => {
    const body = await jsonBody<Omit<SessionFormCancelInput, 'sessionID' | 'formID'>>(c)
    await run(c, () =>
      client.client.session.form.cancel(
        {
          sessionID: c.req.param('threadID'),
          formID: c.req.param('formID'),
          ...body,
        },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })
  app.get('/harness/v1/threads/:threadID/inbox', async (c) => {
    const inbox = await run(c, () =>
      client.client.session.inbox.list(
        { sessionID: c.req.param('threadID') },
        { signal: c.req.raw.signal }
      )
    )
    const subagent = await subagents.has(c.req.param('threadID'), c.req.raw.signal)
    return c.json(
      inbox.map((item) => {
        const record = toHarnessThreadRecord(item)
        if (!subagent || item.type !== 'user') return record
        const origin = subagentOrigin({ type: item.type, metadata: item.payload.metadata })
        return { ...record, payload: { ...item.payload, ...origin } }
      })
    )
  })
  app.delete('/harness/v1/threads/:threadID/inbox/:inboxID', async (c) => {
    await run(c, () =>
      client.client.session.inbox.cancel(
        {
          sessionID: c.req.param('threadID'),
          inboxID: c.req.param('inboxID'),
        },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.get('/harness/v1/permissions', async (c) =>
    c.json(
      await run(c, async () => {
        const output = await client.client.permission.request.list(locationInput(c), {
          signal: c.req.raw.signal,
        })
        return { ...output, data: output.data.map(toHarnessThreadRecord) }
      })
    )
  )
  app.post('/harness/v1/threads/:threadID/permissions/:requestID/reply', async (c) => {
    const body = await jsonBody<Omit<PermissionReplyInput, 'sessionID' | 'requestID'>>(c)
    await run(c, () =>
      client.client.permission.reply(
        {
          sessionID: c.req.param('threadID'),
          requestID: c.req.param('requestID'),
          ...body,
        },
        { signal: c.req.raw.signal }
      )
    )
    return c.body(null, 204)
  })

  app.get('/harness/v1/agents', async (c) =>
    c.json(
      await run(c, () => client.client.agent.list(locationInput(c), { signal: c.req.raw.signal }))
    )
  )
  app.get('/harness/v1/models', async (c) =>
    c.json(
      await run(c, () => client.client.model.list(locationInput(c), { signal: c.req.raw.signal }))
    )
  )
  app.get('/harness/v1/providers', async (c) =>
    c.json(
      await run(c, () =>
        client.client.provider.list(locationInput(c), { signal: c.req.raw.signal })
      )
    )
  )
  app.get('/harness/v1/commands', async (c) =>
    c.json(
      await run(c, () => client.client.command.list(locationInput(c), { signal: c.req.raw.signal }))
    )
  )
  app.get('/harness/v1/skills', async (c) =>
    c.json(
      await run(c, () => client.client.skill.list(locationInput(c), { signal: c.req.raw.signal }))
    )
  )
  app.get('/harness/v1/references', async (c) =>
    c.json(
      await run(c, () =>
        client.client.reference.list(locationInput(c), { signal: c.req.raw.signal })
      )
    )
  )

  app.get('/harness/v1/usage', async (c) => {
    const directory = locationInput(c)?.location?.directory
    const limits = await run(c, () =>
      client.usageLimits({ ...(directory ? { directory } : {}), signal: c.req.raw.signal })
    )
    return c.json({ data: toGoPlanUsage(limits) })
  })

  app.get('/harness/v1/git/log', async (c) =>
    c.json(
      await loadGitLog(
        client,
        {
          directory: c.req.query('directory') ?? '',
          base: c.req.query('base') ?? '',
        },
        c.req.raw.signal
      )
    )
  )

  app.get('/harness/v1/events', (c) =>
    eventStream(client, c.req.raw.signal, async (event) => {
      if (event.type !== 'session.agent.selected' && event.type !== 'session.created') {
        return undefined
      }
      const agent = (event.data as { agent?: unknown } | undefined)?.agent
      if (typeof agent !== 'string') return undefined
      try {
        const agents = await agentsFor(event.location?.directory)
        return threadModeFor(agent, planAvailableFor(agents), agents)
      } catch {
        return undefined
      }
    })
  )

  app.onError((error, c) => {
    if (error instanceof AdapterError || error instanceof RuntimeAdapterError) {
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
    return c.json(
      {
        error: {
          code: 'adapter_error',
          message: error instanceof Error ? error.message : String(error),
        },
      },
      500
    )
  })

  return app
}

async function run<T>(_c: Context, operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    throw toAdapterError(cause)
  }
}

/**
 * Build the harness-neutral VCS summary from OpenCode's VCS endpoints. The
 * OpenCode server owns the filesystem, so base and status are best-effort and
 * ahead/behind are counted through its shell API only for validated refs.
 */
async function loadVcsSummary(
  client: OpenCodeAccess,
  directory: string,
  signal: AbortSignal
): Promise<ClaraVcsSummaryOutput> {
  const input = { location: { directory } }
  const info = (await client.client.vcs.get(input, { signal })).data
  if (!info?.provider) return { location: { directory }, data: null }

  const [baseResult, statusResult, details] = await Promise.all([
    optionalResult(() => client.client.vcs.base(input, { signal }), signal),
    optionalResult(() => client.client.vcs.status(input, { signal }), signal),
    loadGitSummaryDetails(client, { directory }, signal),
  ])
  const base = await normalizeVcsBase(
    client,
    directory,
    baseResult?.data ?? null,
    info.branch.default,
    signal
  )
  const changedFiles =
    statusResult && Array.isArray(statusResult.data) ? statusResult.data.length : null
  const dirty = changedFiles === null ? null : changedFiles > 0
  const [ahead, behind] = base
    ? await Promise.all([
        loadAheadCount(client, { directory, baseRef: base.ref }, signal),
        loadBehindCount(client, { directory, baseName: base.name }, signal),
      ])
    : [null, null]
  const branch: ClaraVcsBranch = { ...info.branch }
  if (!branch.current && !branch.detached) {
    if (details.detached) branch.detached = details.detached
    else if (!branch.default && details.unbornBranch) branch.default = details.unbornBranch
  }

  return {
    location: { directory },
    data: {
      provider: info.provider,
      branch,
      base,
      dirty,
      changedFiles,
      ahead,
      behind,
      worktreeName: details.worktreeName,
      remote: details.remote,
    },
  }
}

async function optionalResult<T>(
  operation: () => Promise<T>,
  signal: AbortSignal
): Promise<T | null> {
  try {
    return await operation()
  } catch (cause) {
    if (signal.aborted) throw cause
    return null
  }
}

/**
 * Resolve the branch base to a commit hash for Clara. The local branch the work
 * started from comes first: OpenCode usually reports the remote's copy, which
 * makes work that is merged locally but not pushed look unmerged. OpenCode's own
 * base and then the default branch cover checkouts without a local base.
 */
async function normalizeVcsBase(
  client: OpenCodeAccess,
  directory: string,
  candidate: ClaraVcsBase | null,
  defaultBranch: string | undefined,
  signal: AbortSignal
): Promise<ClaraVcsBase | null> {
  const local = await loadLocalBase(client, { directory, defaultBranch }, signal)
  if (local) {
    const localRef = `refs/heads/${local.name}`
    const ref = await resolveBaseCommit(client, { directory, ref: localRef }, signal)
    if (ref) return { name: local.name, ref, source: local.source }
  }
  if (candidate) {
    const ref = await resolveBaseCommit(client, { directory, ref: candidate.ref }, signal)
    if (ref) return { name: candidate.name, ref, source: candidate.source }
  }
  if (!defaultBranch) return null
  const ref = await resolveBaseCommit(client, { directory, ref: defaultBranch }, signal)
  return ref ? { name: defaultBranch, ref, source: 'default' } : null
}

async function loadNormalizedVcsBase(
  client: OpenCodeAccess,
  input: LocationInput | undefined,
  signal: AbortSignal
): Promise<{ location: { directory: string }; data: ClaraVcsBase | null }> {
  const requestedDirectory = input?.location?.directory
  const [baseResult, infoResult] = await Promise.all([
    optionalResult(() => client.client.vcs.base(input, { signal }), signal),
    optionalResult(() => client.client.vcs.get(input, { signal }), signal),
  ])
  const location = baseResult?.location ??
    infoResult?.location ?? { directory: requestedDirectory ?? '' }
  const data = await normalizeVcsBase(
    client,
    requestedDirectory ?? location.directory,
    baseResult?.data ?? null,
    infoResult?.data?.branch.default,
    signal
  )
  return { location, data }
}

function eventStream(
  gateway: OpenCodeAccess,
  requestSignal: AbortSignal,
  resolveMode?: (event: HarnessEventShape) => Promise<ClaraThreadMode | undefined>
): Response {
  const encoder = new TextEncoder()
  const controller = new AbortController()
  let closed = false
  let terminal = false
  let started = false
  let lastCommentAt = 0
  let keepalive: ReturnType<typeof setInterval> | undefined
  let unsubscribeBackend: (() => void) | undefined
  let closeTarget: (() => void) | undefined
  let errorTarget: ((cause: unknown) => void) | undefined
  let cleanedUp = false
  let backendChanged = false

  const cleanup = () => {
    if (cleanedUp) return
    cleanedUp = true
    if (!controller.signal.aborted) controller.abort()
    if (keepalive) {
      clearInterval(keepalive)
      keepalive = undefined
    }
    requestSignal.removeEventListener('abort', abort)
    const unsubscribe = unsubscribeBackend
    unsubscribeBackend = undefined
    if (unsubscribe) {
      try {
        unsubscribe()
      } catch {
        // Listener removal should not throw while the stream is tearing down.
      }
    }
  }

  const closeDownstream = () => {
    if (terminal) return
    terminal = true
    closed = true
    try {
      closeTarget?.()
    } catch {
      // The consumer may already have cancelled or closed the stream.
    }
  }

  const errorDownstream = (cause: unknown) => {
    if (terminal) return
    terminal = true
    closed = true
    try {
      errorTarget?.(cause)
    } catch {
      // The consumer may already have cancelled or closed the stream.
    }
  }

  const handleBackendChange = () => {
    if (terminal) return
    backendChanged = true
    closed = true
    cleanup()
    closeDownstream()
  }

  const abort = () => {
    cleanup()
    closeDownstream()
  }

  if (requestSignal.aborted) controller.abort()
  else requestSignal.addEventListener('abort', abort, { once: true })

  const stream = new ReadableStream<Uint8Array>({
    async start(target) {
      closeTarget = () => target.close()
      errorTarget = (cause) => target.error(cause)
      const send = (text: string): boolean => {
        if (closed) return false
        try {
          target.enqueue(encoder.encode(text))
          return true
        } catch {
          closed = true
          return false
        }
      }
      const worktrees = new ThreadWorktreeTracker((threadID, directory) => {
        if (closed) return
        send(
          `data: ${JSON.stringify({
            type: 'thread.worktree.changed',
            created: Date.now(),
            data: { threadID, worktree: directory ? { directory } : null },
          })}\n\n`
        )
      })
      // Comments are only proof of a live subscription once upstream reports
      // activity. Sending one at start would tell the hub a dead harness is up.
      const markStarted = () => {
        if (started || closed) return
        started = true
        lastCommentAt = Date.now()
        send(':\n\n')
      }
      const comment = () => {
        if (!started || closed) return
        const now = Date.now()
        if (now - lastCommentAt < KEEPALIVE_MS) return
        lastCommentAt = now
        send(':\n\n')
      }

      try {
        if (requestSignal.aborted || controller.signal.aborted) {
          closed = true
          closeDownstream()
          return
        }
        // Subscribe before starting the upstream stream so a backend switch
        // between snapshots cannot slip through unnoticed.
        unsubscribeBackend = gateway.onBackendChange(handleBackendChange)
        if (closed || backendChanged || controller.signal.aborted) {
          closeDownstream()
          return
        }

        keepalive = setInterval(comment, KEEPALIVE_MS)
        keepalive.unref?.()
        for await (const event of gateway.client.event.subscribe({
          signal: controller.signal,
          onActivity: markStarted,
        })) {
          if (closed || backendChanged || controller.signal.aborted) break
          markStarted()
          if (closed) break
          const mode = await resolveMode?.(event)
          // A switch while resolving the mode must not leak an old-backend
          // event into the closing stream.
          if (closed || backendChanged || controller.signal.aborted) break
          const mapped = toHarnessEvent(event, mode)
          if (!send(`data: ${JSON.stringify(mapped)}\n\n`)) break
          const threadID =
            mapped.data && typeof mapped.data === 'object'
              ? (mapped.data as { threadID?: unknown }).threadID
              : undefined
          if (mode && mapped.type === 'thread.agent.selected' && typeof threadID === 'string') {
            const reported = send(
              `data: ${JSON.stringify({
                type: 'thread.mode.selected',
                created: Date.now(),
                data: { threadID, mode },
              })}\n\n`
            )
            if (!reported) break
          }
          const worktree = eventWorktreeTarget(event)
          if (worktree && mapped.type !== 'thread.worktree.changed') {
            worktrees.check(worktree.threadID, worktree.directory)
            if (closed) break
          }
        }
        if (!terminal) closeDownstream()
      } catch (cause) {
        if (!terminal) {
          if (controller.signal.aborted || backendChanged) {
            closeDownstream()
          } else {
            try {
              errorDownstream(toAdapterError(cause))
            } catch {
              closeDownstream()
            }
          }
        }
      } finally {
        closed = true
        cleanup()
      }
    },
    cancel() {
      closed = true
      terminal = true
      cleanup()
    },
  })

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    },
  })
}

const SESSION_BULK_PAGE_SIZE = 200
const SESSION_BULK_LIMIT = 100
const SESSION_BULK_WRITE_CONCURRENCY = 8

async function listProjectSessions(
  client: OpenCodeAccess,
  projectID: string,
  archived: boolean | undefined,
  signal: AbortSignal
): Promise<SessionInfo[]> {
  const sessions: SessionInfo[] = []
  const seen = new Set<string>()
  const cursors = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < SESSION_BULK_LIMIT; page += 1) {
    const response = await client.client.session.list(
      {
        project: projectID,
        limit: SESSION_BULK_PAGE_SIZE,
        ...(archived === undefined ? {} : { archived }),
        ...(cursor ? { cursor } : {}),
      },
      { signal }
    )
    for (const session of response.data) {
      if (seen.has(session.id)) continue
      seen.add(session.id)
      sessions.push(session)
    }
    const next = response.cursor.next ?? undefined
    if (!next || cursors.has(next)) break
    cursors.add(next)
    cursor = next
  }
  return sessions
}

async function updateSessions(
  client: OpenCodeAccess,
  sessions: SessionInfo[],
  archived: boolean,
  signal: AbortSignal
): Promise<number> {
  let affected = 0
  await forEachConcurrent(sessions, SESSION_BULK_WRITE_CONCURRENCY, async (session) => {
    await client.client.session.update({ sessionID: session.id, archived }, { signal })
    affected += 1
  })
  return affected
}

async function removeSessions(
  client: OpenCodeAccess,
  sessions: SessionInfo[],
  signal: AbortSignal
): Promise<number> {
  let affected = 0
  await forEachConcurrent(sessions, SESSION_BULK_WRITE_CONCURRENCY, async (session) => {
    await client.client.session.remove({ sessionID: session.id }, { signal })
    affected += 1
  })
  return affected
}

async function forEachConcurrent<T>(
  items: T[],
  concurrency: number,
  run: (item: T) => Promise<void>
): Promise<void> {
  let index = 0
  const count = Math.min(Math.max(concurrency, 1), items.length)
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (true) {
        const current = index
        index += 1
        const item = items[current]
        if (item === undefined) return
        await run(item)
      }
    })
  )
}

function requiredDirectory(c: Context): string {
  const directory = c.req.query('directory') ?? c.req.query('location[directory]')
  if (!directory) throw new AdapterError(400, 'invalid_request', 'A directory is required')
  return directory
}

function locationInput(c: Context): LocationInput | undefined {
  // The harness protocol uses a flat `directory`. Accept OpenCode's nested
  // shape as well so a hub that predates the contract fix keeps resolving the
  // requested location instead of silently falling back to its default.
  const directory = c.req.query('directory') ?? c.req.query('location[directory]')
  return directory ? { location: { directory } } : undefined
}

/**
 * A new thread may omit its model. Ask the harness for its default so the
 * thread arrives with a concrete model instead of falling back to one later.
 * A missing default or a failed lookup leaves the request untouched.
 */
async function withDefaultModel(
  client: OpenCodeAccess,
  body: SessionCreateInput,
  signal: AbortSignal
): Promise<SessionCreateInput> {
  if (body.model) return body
  try {
    const result = await client.client.model.default(
      body.location ? { location: body.location } : undefined,
      { signal }
    )
    const model = result.data
    if (!model) return body
    return { ...body, model: { id: model.modelID, providerID: model.providerID } }
  } catch {
    return body
  }
}

function fileType(value: string | undefined): 'file' | 'directory' | undefined {
  return value === 'file' || value === 'directory' ? value : undefined
}

function threadListInput(c: Context): SessionListInput {
  const order = c.req.query('order')
  return {
    ...(numberQuery(c, 'limit') !== undefined ? { limit: numberQuery(c, 'limit') } : {}),
    ...(order === 'asc' || order === 'desc' ? { order } : {}),
    ...(c.req.query('search') ? { search: c.req.query('search') } : {}),
    ...(c.req.query('parentID') ? { parentID: c.req.query('parentID') } : {}),
    ...(booleanQuery(c, 'archived') !== undefined ? { archived: booleanQuery(c, 'archived') } : {}),
    ...(c.req.query('directory') ? { directory: c.req.query('directory') } : {}),
    ...(c.req.query('project') ? { project: c.req.query('project') } : {}),
    ...(c.req.query('subpath') ? { subpath: c.req.query('subpath') } : {}),
    ...(c.req.query('cursor') ? { cursor: c.req.query('cursor') } : {}),
  }
}

function messageListInput(c: Context): MessageListInput {
  const order = c.req.query('order')
  const type = c.req.query('type') as MessageListInput['type'] | undefined
  return {
    sessionID: c.req.param('threadID') ?? '',
    ...(numberQuery(c, 'limit') !== undefined ? { limit: numberQuery(c, 'limit') } : {}),
    ...(order === 'asc' || order === 'desc' ? { order } : {}),
    ...(c.req.query('cursor') ? { cursor: c.req.query('cursor') } : {}),
    ...(type ? { type } : {}),
  }
}

type HarnessThreadForkShape = {
  sessionID?: string
  threadID?: string
}

type HarnessThreadShape = {
  id?: string
  projectID?: string
  location?: { directory: string }
  fork?: HarnessThreadForkShape
}

function toHarnessThreadFork<T extends HarnessThreadForkShape>(fork: T) {
  const { sessionID, ...rest } = fork
  return {
    ...rest,
    ...(rest.threadID === undefined && typeof sessionID === 'string'
      ? { threadID: sessionID }
      : {}),
  }
}

function toHarnessThread<T extends HarnessThreadShape>(thread: T, mode?: ClaraThreadMode) {
  const { projectID, location, fork, ...rest } = thread
  const worktree =
    typeof thread.id === 'string' && location?.directory
      ? threadWorktree(location.directory, thread.id)
      : undefined
  return {
    ...rest,
    ...(mode ? { mode } : {}),
    ...(projectID ? { harnessProjectID: projectID } : {}),
    ...(fork ? { fork: toHarnessThreadFork(fork) } : {}),
    ...(location ? { location: { directory: location.directory } } : {}),
    ...(worktree ? { worktree: { directory: worktree } } : {}),
  }
}

function toHarnessThreadRecord<T extends { sessionID?: string }>(value: T) {
  const { sessionID, ...rest } = value
  return {
    ...rest,
    ...(typeof sessionID === 'string' ? { threadID: sessionID } : {}),
  }
}

function toHarnessLocation<T extends { directory: string; project: unknown }>(location: T) {
  return { directory: location.directory, harnessProject: location.project }
}

type HarnessEventShape = {
  type?: string
  location?: { directory: string }
  data?: Record<string, unknown>
}

/**
 * The thread and its directory on a session-scoped OpenCode event. A moved or
 * created session carries the new directory in `data.location`; other session
 * events carry the session's location on the event envelope.
 */
function eventWorktreeTarget(
  event: HarnessEventShape
): { threadID: string; directory: string } | undefined {
  if (
    typeof event.type !== 'string' ||
    (!event.type.startsWith('session.') && !event.type.startsWith('thread.'))
  ) {
    return undefined
  }
  const data = event.data
  const sessionID =
    data && typeof data.sessionID === 'string'
      ? data.sessionID
      : data && typeof data.threadID === 'string'
        ? data.threadID
        : undefined
  if (!sessionID) return undefined
  const location = data?.location
  const dataDirectory =
    location &&
    typeof location === 'object' &&
    typeof (location as { directory?: unknown }).directory === 'string'
      ? (location as { directory: string }).directory
      : undefined
  const directory =
    dataDirectory ??
    (typeof event.location?.directory === 'string' ? event.location.directory : undefined)
  if (!directory) return undefined
  return { threadID: sessionID, directory }
}

function toHarnessEvent<T extends HarnessEventShape>(event: T, mode?: ClaraThreadMode) {
  const next: Record<string, unknown> = { ...event }
  if (typeof next.type === 'string' && next.type.startsWith('session.')) {
    next.type = `thread.${next.type.slice('session.'.length)}`
  }
  if (event.location) next.location = { directory: event.location.directory }
  const data = event.data
  if (data && typeof data === 'object') {
    const { projectID, sessionID, form, ...rest } = data as Record<string, unknown>
    const location = rest.location as { directory?: string } | undefined
    next.data = {
      ...rest,
      ...(mode ? { mode } : {}),
      ...(typeof sessionID === 'string' ? { threadID: sessionID } : {}),
      ...(typeof projectID === 'string' ? { harnessProjectID: projectID } : {}),
      ...(form && typeof form === 'object' && !Array.isArray(form)
        ? { form: toHarnessThreadRecord(form as { sessionID?: string }) }
        : {}),
      ...(location && typeof location.directory === 'string'
        ? { location: { directory: location.directory } }
        : {}),
    }
  }
  return next
}
