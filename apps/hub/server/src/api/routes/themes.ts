import { describeRoute, resolver } from 'hono-openapi'
import type { Hono } from 'hono'
import { claraThemeCatalogSchema, claraThemeFileSchema } from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { errorResponse, jsonResponse, responses } from '../schemas.ts'

const THEME_FILE_PATH = '/v1/themes/:registryId/:provider/:product/:version/:file{.+}'

export function registerThemeRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/themes',
    describeRoute({
      tags: ['themes'],
      operationId: 'listThemes',
      summary: 'List verified registry themes',
      description:
        'Returns every theme file the hub can verify across the configured registry sources. ' +
        'The web client reads themes through the hub, never from a custom registry directly.',
      responses: responses(jsonResponse(resolver(claraThemeCatalogSchema), 'Theme catalog')),
    }),
    async (c) => {
      if (!deps.themeCatalog) {
        throw new ApiRequestError(503, 'registry_unavailable', 'The registry is not available.')
      }
      return c.json(await deps.themeCatalog())
    }
  )

  app.get(
    THEME_FILE_PATH,
    describeRoute({
      tags: ['themes'],
      operationId: 'getThemeFile',
      summary: 'Read one verified theme file',
      description:
        'Returns the exact theme bytes after the hub verifies them against the registry hash chain.',
      responses: {
        200: {
          description: 'Theme document',
          content: { 'application/json': { schema: resolver(claraThemeFileSchema) } },
        },
        400: errorResponse,
        401: errorResponse,
        404: errorResponse,
        503: errorResponse,
      },
    }),
    async (c) => {
      if (!deps.themeFile) {
        throw new ApiRequestError(503, 'registry_unavailable', 'The registry is not available.')
      }
      const file = safeThemeFile(c.req.param('file'))
      if (!file) {
        throw new ApiRequestError(400, 'invalid_theme_file', 'The theme file path is invalid.')
      }
      try {
        const result = await deps.themeFile({
          registryId: c.req.param('registryId'),
          provider: c.req.param('provider'),
          product: c.req.param('product'),
          version: c.req.param('version'),
          file,
        })
        const body = new Uint8Array(result.bytes.byteLength)
        body.set(result.bytes)
        return new Response(body.buffer, {
          status: 200,
          headers: {
            'content-type': result.contentType,
            'cache-control': 'no-store',
          },
        })
      } catch (cause) {
        const failure = readRegistryFailure(cause)
        if (failure) throw failure
        throw cause
      }
    }
  )
}

function safeThemeFile(value: string): string | undefined {
  try {
    const decoded = decodeURIComponent(value)
    if (!decoded || decoded.includes('\\') || decoded.includes('\0')) return undefined
    if (decoded.split('/').some((segment) => segment === '..' || segment === '.')) return undefined
    return decoded
  } catch {
    return undefined
  }
}

function readRegistryFailure(cause: unknown): ApiRequestError | undefined {
  if (!cause || typeof cause !== 'object') return undefined
  const record = cause as { status?: unknown; code?: unknown; message?: unknown }
  if (typeof record.status !== 'number' || typeof record.code !== 'string') return undefined
  return new ApiRequestError(
    record.status,
    record.code,
    typeof record.message === 'string' ? record.message : 'Registry request failed'
  )
}
