import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { generateSpecs } from 'hono-openapi'
import { swaggerUI } from '@hono/swagger-ui'
import { SERVER_VERSION } from '../version.ts'
import { RunningActivityService } from '../activity/running.ts'
import { ThreadSignalsService } from '../activity/thread-signals.ts'
import { ApiRequestError, type ApiApp, type ApiDependencies, type ApiVariables } from './context.ts'
import { registerActivityRoutes } from './routes/activity.ts'
import { registerCaseRoutes } from './routes/cases.ts'
import { registerCatalogRoutes } from './routes/catalog.ts'
import { registerDirectoryRoutes } from './routes/directories.ts'
import { registerEventRoutes } from './routes/events.ts'
import { registerFileRoutes } from './routes/files.ts'
import { registerGitRoutes } from './routes/git.ts'
import { registerHarnessRoutes } from './routes/harness.ts'
import { registerHistoryRoutes } from './routes/history.ts'
import { registerLabBridge } from './routes/lab.ts'
import { registerMetaRoutes } from './routes/meta.ts'
import { registerPanelBridge } from './routes/panel.ts'
import { registerRegistryRoutes } from './routes/registry.ts'
import { registerRoutingRoutes } from './routes/routing.ts'
import { registerSpaceRoutes } from './routes/spaces.ts'
import { registerThreadRoutes } from './routes/threads.ts'
import { registerThemeRoutes } from './routes/themes.ts'
import { errorResponse } from './schemas.ts'

const AGENT_HEADER = 'x-clara-agent'
const READONLY_HEADER = 'x-clara-readonly'

export type ApiAppOptions = {
  /** Bearer token for the loopback HTTP listener. Empty disables local HTTP auth. */
  token: string
}

export function createApiApp(deps: ApiDependencies, options: ApiAppOptions): ApiApp {
  const app = new Hono<{ Variables: ApiVariables }>()

  app.use('/v1/*', async (c, next) => {
    if (c.req.header(AGENT_HEADER) === '1') {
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

  registerMetaRoutes(app, deps)
  registerHarnessRoutes(app, deps)
  const threadSignals = new ThreadSignalsService(deps)
  const fallbackRunning = new RunningActivityService(deps)
  registerActivityRoutes(app, deps, () => deps.running?.() ?? fallbackRunning)
  registerSpaceRoutes(app, deps)
  registerThreadRoutes(app, deps, threadSignals)
  registerHistoryRoutes(app, deps)
  registerCaseRoutes(app, deps)
  registerCatalogRoutes(app, deps)
  registerDirectoryRoutes(app, deps)
  registerFileRoutes(app, deps)
  registerGitRoutes(app, deps)
  registerEventRoutes(app, deps)
  registerThemeRoutes(app, deps)
  registerRoutingRoutes(app, deps)
  registerRegistryRoutes(app, deps)
  registerPanelBridge(app, deps)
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
            { name: 'harness', description: 'Paired harnesses and one-time adapter pairings' },
            { name: 'activity', description: 'Running threads across paired harnesses' },
            {
              name: 'spaces',
              description: 'Spaces, projects, locations, files, VCS, and worktrees',
            },
            { name: 'threads', description: 'Thread lifecycle and prompts' },
            { name: 'history', description: 'Retained hub transcript history' },
            { name: 'cases', description: 'Case lifecycle, plans, notes, and summaries' },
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
