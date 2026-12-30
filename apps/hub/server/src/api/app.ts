import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { generateSpecs } from 'hono-openapi'
import { swaggerUI } from '@hono/swagger-ui'
import { SERVER_VERSION } from '../version.ts'
import { RunningActivityService } from '../activity/running.ts'
import { ThreadSignalsService } from '../activity/thread-signals.ts'
import {
  ApiRequestError,
  TRUSTED_API_HEADER,
  type ApiApp,
  type ApiDependencies,
  type ApiVariables,
} from './context.ts'
import { registerActivityRoutes } from './routes/activity.ts'
import { registerHarnessControlRoutes } from './routes/harness-control.ts'
import { registerHostRoutes } from './routes/host.ts'
import { registerVoiceRoutes } from './routes/voice.ts'
import { registerInstallRoutes } from './routes/install.ts'
import { registerOrchestrationRoutes } from './routes/orchestration.ts'
import { registerSshLinkRoutes } from './routes/ssh-links.ts'
import { registerAccessRoutes } from './routes/access.ts'
import { registerControlRoutes } from './routes/controls.ts'
import { registerCaseRoutes } from './routes/cases.ts'
import { registerAgentCaseRoutes } from './routes/cases-agent.ts'
import { registerCatalogRoutes } from './routes/catalog.ts'
import { registerUsageReminderRoutes } from './routes/usage-reminders.ts'
import { registerDirectoryRoutes } from './routes/directories.ts'
import { registerEventRoutes } from './routes/events.ts'
import { registerFileRoutes } from './routes/files.ts'
import { registerGitRoutes } from './routes/git.ts'
import { registerHarnessRoutes } from './routes/harness.ts'
import { registerHistoryRoutes } from './routes/history.ts'
import { registerHubRoutes } from './routes/hub.ts'
import { registerLabBridge } from './routes/lab.ts'
import { registerMetaRoutes } from './routes/meta.ts'
import { registerPanelAuthRoutes } from './routes/panel-auth.ts'
import { registerRegistryRoutes } from './routes/registry.ts'
import { registerRoutingRoutes } from './routes/routing.ts'
import { registerSpaceRoutes } from './routes/spaces.ts'
import { registerThreadRoutes } from './routes/threads.ts'
import { registerThreadArtifactRoutes } from './routes/thread-artifacts.ts'
import { registerThreadNotesRoutes } from './routes/thread-notes.ts'
import { registerThreadStarsRoutes } from './routes/thread-stars.ts'
import { registerModelFavoriteRoutes } from './routes/model-favorites.ts'
import { registerThemeRoutes } from './routes/themes.ts'
import { readControlFailure } from '../panel/controls.ts'
import { errorResponse } from './schemas.ts'

const AGENT_HEADER = 'x-clara-agent'
const READONLY_HEADER = 'x-clara-readonly'
const SETUP_ALLOWED_PATHS = new Set([
  '/v1/panel-auth/status',
  '/v1/panel-auth/login',
  '/v1/panel-auth/setup',
])

export type ApiAppOptions = {
  /** Bearer token for the loopback HTTP listener. Empty disables local HTTP auth. */
  token: string
}

export function createApiApp(deps: ApiDependencies, options: ApiAppOptions): ApiApp {
  const app = new Hono<{ Variables: ApiVariables }>()

  app.use('/v1/*', async (c, next) => {
    if (c.req.header(TRUSTED_API_HEADER) === '1' || c.req.header(AGENT_HEADER) === '1') {
      c.set('authenticated', true)
    } else {
      const token = bearer(c.req.header('authorization'))
      if (!token || !sameToken(token, options.token)) {
        return c.json(
          { error: { code: 'unauthorized', message: 'A valid API token is required' } },
          401
        )
      }
      c.set('authenticated', true)
    }

    if (
      c.req.header(READONLY_HEADER) === '1' &&
      c.req.method !== 'GET' &&
      c.req.method !== 'HEAD'
    ) {
      return c.json({ error: { code: 'read_only', message: 'This API client is read-only' } }, 403)
    }

    await next()
  })

  // Before the owner exists the API only exposes the panel sign-in/setup
  // endpoints and health. The private host enforces this too, so it also holds
  // before the local listener starts.
  app.use('*', async (c, next) => {
    const auth = deps.panelAuth?.()
    if (
      auth &&
      !auth.configured() &&
      c.req.path !== '/health' &&
      !SETUP_ALLOWED_PATHS.has(c.req.path)
    ) {
      return c.json(
        {
          error: {
            code: 'setup_required',
            message: 'Create the hub owner account before using the hub API',
          },
        },
        503
      )
    }
    await next()
  })

  registerPanelAuthRoutes(app, deps)
  registerAccessRoutes(app, deps)
  registerHubRoutes(app, deps)
  registerMetaRoutes(app, deps)
  registerHarnessRoutes(app, deps)
  registerHarnessControlRoutes(app, deps)
  registerInstallRoutes(app, deps)
  registerSshLinkRoutes(app, deps)
  registerOrchestrationRoutes(app, deps)
  registerHostRoutes(app, deps)
  registerVoiceRoutes(app, deps)
  registerControlRoutes(app, deps)
  deps.cloudflare?.()?.registerRoutes(app)
  const threadSignals = new ThreadSignalsService(deps)
  const fallbackRunning = new RunningActivityService(deps)
  registerActivityRoutes(app, deps, () => deps.running?.() ?? fallbackRunning)
  registerSpaceRoutes(app, deps)
  registerThreadRoutes(app, deps, threadSignals)
  registerThreadNotesRoutes(app, deps)
  registerThreadArtifactRoutes(app, deps)
  registerThreadStarsRoutes(app, deps)
  registerModelFavoriteRoutes(app, deps)
  registerHistoryRoutes(app, deps)
  registerCaseRoutes(app, deps)
  registerAgentCaseRoutes(app, deps)
  registerCatalogRoutes(app, deps)
  registerUsageReminderRoutes(app, deps)
  registerDirectoryRoutes(app, deps)
  registerFileRoutes(app, deps)
  registerGitRoutes(app, deps)
  registerEventRoutes(app, deps)
  registerThemeRoutes(app, deps)
  registerRoutingRoutes(app, deps)
  registerRegistryRoutes(app, deps)
  registerLabBridge(app, deps)

  let spec: Record<string, unknown> | undefined
  const openapi = async (): Promise<Record<string, unknown>> => {
    if (!spec) {
      spec = (await generateSpecs(app, {
        documentation: {
          openapi: '3.1.0',
          info: {
            title: 'Clara Hub API',
            version: SERVER_VERSION,
            description:
              'Typed API for the Clara hub. The browser uses this API over the E2EE WebSocket; ' +
              'the loopback HTTP listener is for local tools and MCP.',
          },
          servers: [{ url: '/' }],
          tags: [
            { name: 'meta', description: 'Hub and harness status' },
            { name: 'panel-auth', description: 'Hub panel owner sign-in and session state' },
            { name: 'access', description: 'Browser clients, paired devices, and pairing codes' },
            { name: 'hub', description: 'Hub status and activity logs' },
            { name: 'harness', description: 'Paired harnesses and one-time adapter pairings' },
            { name: 'activity', description: 'Running threads across paired harnesses' },
            {
              name: 'spaces',
              description: 'Spaces, projects, locations, files, and VCS',
            },
            { name: 'threads', description: 'Thread lifecycle and prompts' },
            { name: 'history', description: 'Retained hub transcript history' },
            { name: 'cases', description: 'Case collections, explicit thread links, and logs' },
            { name: 'messages', description: 'Thread messages' },
            { name: 'forms', description: 'Agent question forms' },
            { name: 'inbox', description: 'Thread inbox items' },
            { name: 'permissions', description: 'Permission requests' },
            {
              name: 'catalog',
              description: 'Agents, models, providers, commands, skills, and references',
            },
            { name: 'git', description: 'Git history' },
            { name: 'directories', description: 'Host directory browsing and creation' },
            { name: 'files', description: 'Location file browsing and reads' },
            { name: 'events', description: 'Live harness events' },
            { name: 'routing', description: 'Engine routing defaults and catalogs' },
            { name: 'registry', description: 'Registry sources and the verified package catalog' },
            { name: 'themes', description: 'Verified registry theme catalog and files' },
            { name: 'lab', description: 'Clara Lab bridge and local service control' },
            { name: 'ssh-links', description: 'Hub-owned SSH reverse-forward host links' },
            { name: 'orchestration', description: 'Local orchestration service state' },
            { name: 'host', description: 'Host service, interface, and runner controls' },
            { name: 'voice', description: 'Local speech capabilities and speech event streams' },
            { name: 'controls', description: 'Hub feature, connection, sync, and config controls' },
            { name: 'cloudflare', description: 'Optional Cloudflare relay deployment' },
          ],
          components: {
            securitySchemes: {
              bearerAuth: {
                type: 'http',
                scheme: 'bearer',
              },
            },
          },
          security: [{ bearerAuth: [] }],
        },
        defaultValidationErrorResponse: errorResponse,
        exclude: ['/health', '/openapi.json', '/docs'],
      })) as Record<string, unknown>
    }
    return spec
  }

  app.get('/openapi.json', async (c) => c.json(await openapi()))
  app.get('/docs', swaggerUI({ url: '/openapi.json' }))

  app.notFound((c) =>
    c.json({ error: { code: 'not_found', message: 'Unknown API endpoint' } }, 404)
  )

  app.onError((error, c) => {
    if (error instanceof ApiRequestError) {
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

    const failure = readControlFailure(error)
    if (failure) {
      return c.json(
        { error: { code: failure.code, message: failure.message } },
        failure.status as 400
      )
    }

    if (error instanceof HTTPException && error.status === 400) {
      return c.json(
        { error: { code: 'invalid_json', message: 'The request body is not JSON' } },
        400
      )
    }

    deps.log('api request failed', error)
    return c.json(
      { error: { code: 'internal', message: 'The hub API could not complete the request' } },
      500
    )
  })

  return {
    fetch: async (request) => app.fetch(request),
    openapi,
  }
}

function bearer(value: string | undefined): string | undefined {
  if (!value) return undefined
  const match = /^Bearer\s+(.+)$/i.exec(value.trim())
  return match?.[1]?.trim()
}

function sameToken(left: string, right: string): boolean {
  if (!right) return false
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  if (a.byteLength !== b.byteLength) return false
  return timingSafeEqual(a, b)
}
