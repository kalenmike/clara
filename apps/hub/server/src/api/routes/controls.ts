import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraHubAgentStoppedUpdateSchema,
  claraHubCasesCatalogSchema,
  claraHubCasesResponseSchema,
  claraHubCasesUpdateSchema,
  claraHubConfigResponseSchema,
  claraHubConfigUpdateSchema,
  claraHubControlsResponseSchema,
  claraHubFeatureNameSchema,
  claraHubFeatureUpdateSchema,
  claraHubHistoryUpdateSchema,
  claraHubMonitoringUpdateSchema,
  claraHubPushStorageResponseSchema,
  claraHubRelayMutationResponseSchema,
  claraHubRelayUpdateSchema,
  claraHubSnoozeSettingsSchema,
  claraHubSyncUpdateSchema,
  claraThreadMonitorResponseSchema,
  type ClaraHubCasesControl,
  type ClaraHubCasesUpdate,
} from '@clara/api-contract'
import { readControlFailure } from '../../panel/controls.ts'
import { controlBodyLimit } from '../body-limit.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'
import { invalidBodyHook } from '../validation.ts'

const CONTROLS_TAG = 'controls'

export function registerControlRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/controls',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'getHubControls',
      summary: 'Read the hub control settings',
      responses: responses(jsonResponse(resolver(claraHubControlsResponseSchema), 'Hub controls')),
    }),
    (c) => c.json({ controls: controls(deps).read() })
  )

  app.put(
    '/v1/features/:feature',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'setHubFeature',
      summary: 'Enable or disable one hub feature',
      responses: responses(jsonResponse(resolver(claraHubControlsResponseSchema), 'Hub controls')),
    }),
    validator('param', z.object({ feature: claraHubFeatureNameSchema }), invalidBodyHook),
    controlBodyLimit,
    validator('json', claraHubFeatureUpdateSchema, invalidBodyHook),
    async (c) => {
      const { feature } = c.req.valid('param')
      const { enabled } = c.req.valid('json')
      return c.json({
        controls: await mapControl(() => controls(deps).setFeature(feature, enabled)),
      })
    }
  )

  app.put(
    '/v1/agent/stopped',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'setHubConnectionsStopped',
      summary: 'Turn every hub connection off or back on',
      responses: responses(jsonResponse(resolver(claraHubControlsResponseSchema), 'Hub controls')),
    }),
    controlBodyLimit,
    validator('json', claraHubAgentStoppedUpdateSchema, invalidBodyHook),
    async (c) => {
      const { stopped } = c.req.valid('json')
      return c.json({ controls: await mapControl(() => controls(deps).setStopped(stopped)) })
    }
  )

  app.put(
    '/v1/monitoring',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'setHubMonitoring',
      summary: 'Enable or disable traffic monitoring',
      responses: responses(jsonResponse(resolver(claraHubControlsResponseSchema), 'Hub controls')),
    }),
    controlBodyLimit,
    validator('json', claraHubMonitoringUpdateSchema, invalidBodyHook),
    async (c) => {
      const { enabled } = c.req.valid('json')
      return c.json({ controls: await mapControl(() => controls(deps).setMonitoring(enabled)) })
    }
  )

  app.put(
    '/v1/sync',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'setHubSync',
      summary: 'Change client settings sync and its check cadence',
      responses: responses(jsonResponse(resolver(claraHubControlsResponseSchema), 'Hub controls')),
    }),
    controlBodyLimit,
    validator('json', claraHubSyncUpdateSchema, invalidBodyHook),
    async (c) => {
      const update = c.req.valid('json')
      return c.json({ controls: await mapControl(() => controls(deps).setSync(update)) })
    }
  )

  app.get(
    '/v1/snooze',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'getHubSnoozeSettings',
      summary: 'Read how long a snoozed thread stays snoozed',
      responses: responses(jsonResponse(resolver(claraHubSnoozeSettingsSchema), 'Snooze settings')),
    }),
    (c) => c.json(snooze(deps).read())
  )

  app.patch(
    '/v1/snooze',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'updateHubSnoozeSettings',
      summary: 'Change how long every snoozed thread stays snoozed',
      responses: responses(jsonResponse(resolver(claraHubSnoozeSettingsSchema), 'Snooze settings')),
    }),
    controlBodyLimit,
    validator('json', claraHubSnoozeSettingsSchema, invalidBodyHook),
    (c) => c.json(snooze(deps).update(c.req.valid('json')))
  )

  app.get(
    '/v1/config',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'getHubConfig',
      summary: 'Read the editable hub configuration',
      responses: responses(
        jsonResponse(resolver(claraHubConfigResponseSchema), 'Hub configuration')
      ),
    }),
    (c) => c.json({ config: controls(deps).readConfig() })
  )

  app.patch(
    '/v1/config',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'updateHubConfig',
      summary: 'Change direct access, the Web URL, or the VAPID contact',
      responses: responses(
        jsonResponse(resolver(claraHubConfigResponseSchema), 'Hub configuration')
      ),
    }),
    controlBodyLimit,
    validator('json', claraHubConfigUpdateSchema, invalidBodyHook),
    async (c) => {
      const update = c.req.valid('json')
      const config = await mapControl(() => controls(deps).updateConfig(update))
      return c.json({ config })
    }
  )

  app.put(
    '/v1/relay',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'updateHubRelay',
      summary: 'Save the relay URL and hub token',
      responses: responses(
        jsonResponse(resolver(claraHubRelayMutationResponseSchema), 'Hub configuration')
      ),
    }),
    controlBodyLimit,
    validator('json', claraHubRelayUpdateSchema, invalidBodyHook),
    async (c) => {
      const update = c.req.valid('json')
      return c.json(await mapControl(() => controls(deps).updateRelay(update)))
    }
  )

  app.delete(
    '/v1/relay',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'clearHubRelay',
      summary: 'Clear panel-managed relay values',
      responses: responses(
        jsonResponse(resolver(claraHubRelayMutationResponseSchema), 'Hub configuration')
      ),
    }),
    async (c) => c.json(await mapControl(() => controls(deps).clearRelay()))
  )

  app.post(
    '/v1/relay/room',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'regenerateHubRelayRoom',
      summary: 'Regenerate the relay room and invalidate existing pairings',
      responses: responses(
        jsonResponse(resolver(claraHubRelayMutationResponseSchema), 'Hub configuration')
      ),
    }),
    async (c) => c.json(await mapControl(() => controls(deps).regenerateRelayRoom()))
  )

  app.post(
    '/v1/push/storage/reload',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'reloadHubPushStorage',
      summary: 'Retry reading the push subscription file',
      responses: responses(
        jsonResponse(resolver(claraHubPushStorageResponseSchema), 'Push storage')
      ),
    }),
    async (c) => c.json({ storage: await mapControl(() => controls(deps).reloadPushStorage()) })
  )

  app.post(
    '/v1/push/storage/reset',
    describeRoute({
      tags: [CONTROLS_TAG],
      operationId: 'resetHubPushStorage',
      summary: 'Delete every stored push subscription',
      responses: responses(
        jsonResponse(resolver(claraHubPushStorageResponseSchema), 'Push storage')
      ),
    }),
    async (c) => c.json({ storage: await mapControl(() => controls(deps).resetPushStorage()) })
  )

  app.get(
    '/v1/history/settings',
    describeRoute({
      tags: ['history'],
      operationId: 'getHubHistorySettings',
      summary: 'Read retained history and its maintenance policy',
      responses: responses(jsonResponse(resolver(claraHubControlsResponseSchema), 'Hub controls')),
    }),
    (c) => c.json({ controls: controls(deps).read() })
  )

  app.patch(
    '/v1/history/settings',
    describeRoute({
      tags: ['history'],
      operationId: 'updateHubHistorySettings',
      summary: 'Change retained history capture, sealing, or retention',
      responses: responses(jsonResponse(resolver(claraHubControlsResponseSchema), 'Hub controls')),
    }),
    controlBodyLimit,
    validator('json', claraHubHistoryUpdateSchema, invalidBodyHook),
    async (c) => {
      const update = c.req.valid('json')
      return c.json({ controls: await mapControl(() => controls(deps).setHistory(update)) })
    }
  )

  app.get(
    '/v1/cases/settings',
    describeRoute({
      tags: ['cases'],
      operationId: 'getHubCaseSettings',
      summary: 'Read hub-wide Case settings',
      responses: responses(jsonResponse(resolver(claraHubCasesResponseSchema), 'Case settings')),
    }),
    (c) => c.json({ cases: caseSettings(deps).read() })
  )

  app.patch(
    '/v1/cases/settings',
    describeRoute({
      tags: ['cases'],
      operationId: 'updateHubCaseSettings',
      summary: 'Change hub-wide Case settings',
      responses: responses(jsonResponse(resolver(claraHubCasesResponseSchema), 'Case settings')),
    }),
    controlBodyLimit,
    validator('json', claraHubCasesUpdateSchema, invalidBodyHook),
    async (c) => {
      const source = caseSettings(deps)
      const merged = mergeCasesUpdate(source.read(), c.req.valid('json'))
      if (typeof merged === 'string') {
        throw new ApiRequestError(400, 'invalid_body', `Invalid or unknown field: ${merged}`)
      }
      const cases = await mapControl(() => source.update(merged))
      return c.json({ cases })
    }
  )

  app.get(
    '/v1/cases/catalog',
    describeRoute({
      tags: ['cases'],
      operationId: 'getHubCaseCatalog',
      summary: 'Load the provider/model catalog for one paired adapter',
      responses: responses(
        jsonResponse(resolver(claraHubCasesCatalogSchema), 'Case model catalog')
      ),
    }),
    async (c) => {
      const adapterId = c.req.query('adapterId')?.trim()
      if (!adapterId || adapterId.length > 200) {
        throw new ApiRequestError(400, 'invalid_query', 'A valid adapterId is required')
      }
      const source = caseSettings(deps)
      try {
        return c.json(await source.catalog(adapterId))
      } catch (cause) {
        const failure = readControlFailure(cause)
        if (failure) throw new ApiRequestError(failure.status, failure.code, failure.message)
        deps.log('hub case catalog failed', cause)
        throw new ApiRequestError(502, 'catalog_failed', 'Could not load the adapter model catalog')
      }
    }
  )

  app.get(
    '/v1/threads/monitor',
    describeRoute({
      tags: ['threads'],
      operationId: 'monitorThreads',
      summary: 'Read a cross-harness thread monitor snapshot',
      responses: responses(
        jsonResponse(resolver(claraThreadMonitorResponseSchema), 'Thread monitor')
      ),
    }),
    async (c) => {
      const source = deps.threadMonitor?.()
      if (!source) {
        throw new ApiRequestError(503, 'threads_unavailable', 'Thread monitoring is unavailable')
      }
      const query = monitorQuery(new URL(c.req.url).searchParams)
      if (!query.ok) throw new ApiRequestError(400, 'invalid_query', query.message)
      try {
        return c.json(await source.load(query.value, c.req.raw.signal))
      } catch (cause) {
        deps.log('hub thread monitor failed', cause)
        throw new ApiRequestError(
          500,
          'threads_failed',
          'Could not read threads from paired harnesses'
        )
      }
    }
  )
}

function controls(deps: ApiDependencies) {
  const source = deps.hubControls?.()
  if (!source) {
    throw new ApiRequestError(503, 'controls_unavailable', 'Hub controls are not available')
  }
  return source
}

function snooze(deps: ApiDependencies) {
  const source = deps.snooze?.()
  if (!source) {
    throw new ApiRequestError(503, 'controls_unavailable', 'Snooze settings are not available')
  }
  return source
}

function caseSettings(deps: ApiDependencies) {
  const source = deps.caseSettings?.()
  if (!source) {
    throw new ApiRequestError(
      503,
      'cases_unavailable',
      'Case management is unavailable on this hub'
    )
  }
  return source
}

async function mapControl<T>(operation: () => Promise<T> | T): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    if (cause instanceof ApiRequestError) throw cause
    const failure = readControlFailure(cause)
    if (failure) throw new ApiRequestError(failure.status, failure.code, failure.message)
    throw cause
  }
}

function mergeCasesUpdate(
  current: ClaraHubCasesControl,
  patch: ClaraHubCasesUpdate
): ClaraHubCasesUpdate | string {
  const target = patch.target ?? current.target
  const next: ClaraHubCasesUpdate = { ...patch, target }
  if (target === 'thread') {
    next.adapterId = ''
    next.provider = ''
    next.model = ''
    return next
  }
  const touchesTarget =
    patch.target !== undefined ||
    patch.adapterId !== undefined ||
    patch.provider !== undefined ||
    patch.model !== undefined
  if (!touchesTarget && patch.enabled === false) return next
  const adapterId = (patch.adapterId ?? current.adapterId).trim()
  const provider = (patch.provider ?? current.provider).trim()
  const model = (patch.model ?? current.model).trim()
  if (!adapterId) return 'adapterId'
  if (!provider) return 'provider'
  if (!model) return 'model'
  next.adapterId = adapterId
  next.provider = provider
  next.model = model
  return next
}

type MonitorQueryResult =
  | {
      ok: true
      value: {
        harnessID?: string
        running?: boolean
        archived?: boolean
        q?: string
        limit?: number
      }
    }
  | { ok: false; message: string }

function monitorQuery(params: URLSearchParams): MonitorQueryResult {
  const query: Extract<MonitorQueryResult, { ok: true }>['value'] = {}
  const harnessID = params.get('harnessID')
  if (harnessID !== null) {
    const value = harnessID.trim()
    if (!value || value.length > 128) return { ok: false, message: 'Invalid harnessID' }
    query.harnessID = value
  }
  const running = booleanParam(params, 'running')
  if (running === 'invalid') return { ok: false, message: 'Invalid running filter' }
  if (running !== undefined) query.running = running
  const archived = booleanParam(params, 'archived')
  if (archived === 'invalid') return { ok: false, message: 'Invalid archived filter' }
  if (archived !== undefined) query.archived = archived
  const search = params.get('q')
  if (search !== null) {
    const value = search.trim()
    if (value.length > 200) return { ok: false, message: 'Search text is too long' }
    if (value) query.q = value
  }
  const limit = params.get('limit')
  if (limit !== null) {
    if (!/^\d+$/.test(limit)) return { ok: false, message: 'Invalid limit' }
    const value = Number(limit)
    if (value < 1 || value > 500) return { ok: false, message: 'Limit must be between 1 and 500' }
    query.limit = value
  }
  return { ok: true, value: query }
}

function booleanParam(params: URLSearchParams, name: string): boolean | undefined | 'invalid' {
  const value = params.get(name)
  if (value === null) return undefined
  if (value === 'true') return true
  if (value === 'false') return false
  return 'invalid'
}
