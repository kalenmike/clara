import {
  claraModelListOutputSchema,
  claraProviderListOutputSchema,
  claraRoutingScopeTypes,
  type ClaraModel,
  type ClaraProvider,
  type ClaraRoutingCatalog,
  type ClaraRoutingCatalogProvider,
  type ClaraRoutingDefaults,
  type ClaraRoutingScope,
  type ClaraRoutingScopeType,
  type ClaraRoutingUpdate,
} from '@clara/api-contract'
import { clientURL, ensureToken } from '@clara/service-control'
import type { ZodType } from 'zod'
import type { HarnessManager } from '../harness/manager.ts'
import { HarnessOfflineError, type HarnessConnection } from '../harness/types.ts'

export type RoutingHarness = Pick<HarnessManager, 'listAll' | 'requestFor'>

export type RoutingServiceOptions = {
  /** The paired harness manager used to load provider/model catalogs. */
  harness?: RoutingHarness
  /** True while the engine is reachable; a disabled engine answers 503. */
  available?: () => boolean
  /** Called after routing changes, so the hub can refresh compiled plans. */
  onUpdate?: () => void
  log?: (message: string, detail?: unknown) => void
}

export type RoutingFailure = {
  status: number
  code: string
  message: string
}

/** A routing control error the API and panel facade can return without a 500. */
export class RoutingError extends Error implements RoutingFailure {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'RoutingError'
    this.status = status
    this.code = code
  }
}

/** Read a thrown routing failure without depending on the concrete error class. */
export function readRoutingFailure(cause: unknown): RoutingFailure | undefined {
  if (!cause || typeof cause !== 'object') return undefined
  const record = cause as { status?: unknown; code?: unknown; message?: unknown }
  if (
    typeof record.status !== 'number' ||
    !Number.isInteger(record.status) ||
    record.status < 400 ||
    record.status > 599 ||
    typeof record.code !== 'string' ||
    typeof record.message !== 'string'
  ) {
    return undefined
  }
  return { status: record.status, code: record.code, message: record.message }
}

const ROUTING_TIMEOUT_MS = 5_000
const CATALOG_TIMEOUT_MS = 8_000

/**
 * The hub control-plane surface for engine routing defaults. Every call
 * contacts the loopback engine with the hub's token; callers never see that
 * token. Selection mapping converts the engine's snake_case rows into the
 * camelCase API shape.
 */
export class RoutingService {
  private readonly options: RoutingServiceOptions

  constructor(options: RoutingServiceOptions = {}) {
    this.options = options
  }

  /** Read the workspace defaults and every scoped override. */
  async read(workspace?: string): Promise<ClaraRoutingDefaults> {
    this.requireAvailable()
    const trimmed = workspace?.trim()
    const path = trimmed ? `/v1/routing?workspace=${encodeURIComponent(trimmed)}` : '/v1/routing'
    const value = await this.engineJSON(path)
    return routingFromEngine(value)
  }

  /** Persist one scope selection; an empty selection clears the row. */
  async update(input: ClaraRoutingUpdate): Promise<ClaraRoutingDefaults> {
    this.requireAvailable()
    if (!isRoutingScopeType(input.scopeType)) {
      throw new RoutingError(
        400,
        'invalid_scope',
        `scopeType must be one of ${claraRoutingScopeTypes.join(', ')}`
      )
    }
    if (input.scopeType !== 'workspace' && !input.scopeId?.trim()) {
      throw new RoutingError(
        400,
        'scope_id_required',
        'A scope id is required for every routing scope except workspace'
      )
    }
    const body = {
      ...(input.workspace?.trim() ? { workspace: input.workspace.trim() } : {}),
      scope_type: input.scopeType,
      ...(input.scopeId?.trim() ? { scope_id: input.scopeId.trim() } : {}),
      ...(input.adapter?.trim() ? { adapter: input.adapter.trim() } : {}),
      ...(input.provider?.trim() ? { provider: input.provider.trim() } : {}),
      ...(input.model?.trim() ? { model: input.model.trim() } : {}),
    }
    const value = await this.engineJSON('/v1/routing', {
      method: 'PUT',
      body: JSON.stringify(body),
    })
    this.options.onUpdate?.()
    return routingFromEngine(value)
  }

  /** Clear one scope, or the workspace row when no id is given. */
  clear(scopeType: ClaraRoutingScopeType, scopeId?: string): Promise<ClaraRoutingDefaults> {
    return this.update({
      scopeType,
      ...(scopeType !== 'workspace' && scopeId ? { scopeId } : {}),
    })
  }

  /** Load the provider/model catalog for one online harness kind. */
  async catalog(adapterId: string): Promise<ClaraRoutingCatalog> {
    this.requireAvailable()
    const harness = this.options.harness
    if (!harness) throw this.unavailable()

    const kind = adapterId.trim()
    if (!kind) {
      throw new RoutingError(400, 'invalid_adapter', 'A harness kind is required')
    }
    const connection = harness
      .listAll()
      .find((entry) => entry.kind === kind && entry.online && !entry.forgottenAt)
    if (!connection) {
      return {
        kind,
        providers: [],
        warning: `No online ${kind} adapter is paired; connect one to load providers and models.`,
      }
    }

    const catalog = await loadHarnessCatalog(harness, connection)
    return { kind, providers: buildCatalogProviders(catalog.providers, catalog.models) }
  }

  private unavailable(): RoutingError {
    return new RoutingError(
      503,
      'routing_unavailable',
      'Engine routing is unavailable until orchestration is running'
    )
  }

  private requireAvailable(): void {
    if (this.options.available && !this.options.available()) throw this.unavailable()
  }

  private async engineJSON(path: string, init?: RequestInit): Promise<unknown> {
    let token: string
    try {
      token = ensureToken()
    } catch (cause) {
      throw new RoutingError(
        503,
        'routing_unavailable',
        `The engine token could not be read: ${cause instanceof Error ? cause.message : String(cause)}`
      )
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), ROUTING_TIMEOUT_MS)
    try {
      const response = await fetch(`${clientURL()}${path}`, {
        ...init,
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${token}`,
          ...(init?.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(init?.headers as Record<string, string> | undefined),
        },
        signal: controller.signal,
      })
      if (!response.ok) {
        throw new RoutingError(
          502,
          'routing_failed',
          `The engine answered ${response.status} for ${path}`
        )
      }
      return await response.json()
    } catch (cause) {
      if (cause instanceof RoutingError) throw cause
      this.options.log?.('engine routing request failed', { path, cause })
      throw new RoutingError(
        503,
        'routing_unreachable',
        'The engine is not reachable; start orchestration from the panel and try again'
      )
    } finally {
      clearTimeout(timer)
    }
  }
}

type EngineRoutingResponse = {
  workspace?: unknown
  scopes?: unknown
}

function routingFromEngine(value: unknown): ClaraRoutingDefaults {
  if (!value || typeof value !== 'object') {
    throw new RoutingError(502, 'routing_invalid', 'The engine returned invalid routing data')
  }
  const response = value as EngineRoutingResponse
  if (typeof response.workspace !== 'string') {
    throw new RoutingError(502, 'routing_invalid', 'The engine returned invalid routing data')
  }
  const scopes = Array.isArray(response.scopes)
    ? response.scopes
        .map(routingScopeFromEngine)
        .filter((scope): scope is ClaraRoutingScope => scope !== undefined)
    : []
  return { workspace: response.workspace, scopes }
}

function routingScopeFromEngine(value: unknown): ClaraRoutingScope | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  if (!isRoutingScopeType(row.scope_type)) return undefined
  return {
    scopeType: row.scope_type,
    scopeId: typeof row.scope_id === 'string' ? row.scope_id : '',
    adapter: typeof row.adapter === 'string' ? row.adapter : '',
    provider: typeof row.provider === 'string' ? row.provider : '',
    model: typeof row.model === 'string' ? row.model : '',
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
  }
}

function isRoutingScopeType(value: unknown): value is ClaraRoutingScopeType {
  return claraRoutingScopeTypes.some((scope) => scope === value)
}

type HarnessCatalog = {
  providers: ClaraProvider[]
  models: ClaraModel[]
}

/** Load and validate one online adapter's provider and model lists. */
async function loadHarnessCatalog(
  harness: RoutingHarness,
  connection: HarnessConnection
): Promise<HarnessCatalog> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CATALOG_TIMEOUT_MS)
  try {
    const [providerResponse, modelResponse] = await Promise.all([
      harness.requestFor(
        connection.harnessId,
        { method: 'GET', path: '/providers' },
        controller.signal
      ),
      harness.requestFor(
        connection.harnessId,
        { method: 'GET', path: '/models' },
        controller.signal
      ),
    ])
    if (!providerResponse.ok || !modelResponse.ok) {
      const status = !providerResponse.ok ? providerResponse.status : modelResponse.status
      throw new RoutingError(
        502,
        'catalog_failed',
        `The adapter could not list models (${status}).`
      )
    }
    const providers = parseCatalog(
      claraProviderListOutputSchema,
      await providerResponse.json(),
      'provider list'
    )
    const models = parseCatalog(
      claraModelListOutputSchema,
      await modelResponse.json(),
      'model list'
    )
    return { providers: providers.data, models: models.data }
  } catch (cause) {
    if (cause instanceof RoutingError) throw cause
    if (cause instanceof HarnessOfflineError) {
      throw new RoutingError(
        503,
        'adapter_offline',
        'That adapter went offline while loading models'
      )
    }
    throw new RoutingError(502, 'catalog_failed', 'Could not load the adapter model catalog')
  } finally {
    clearTimeout(timer)
  }
}

function parseCatalog<T>(schema: ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new RoutingError(502, 'catalog_invalid', `The adapter returned an invalid ${label}`)
  }
  return result.data
}

function buildCatalogProviders(
  providers: ClaraProvider[],
  models: ClaraModel[]
): ClaraRoutingCatalogProvider[] {
  const names = new Map(providers.map((provider) => [provider.id, provider.name]))
  const ids = new Set<string>()
  for (const provider of providers) ids.add(provider.id)
  for (const model of models) ids.add(model.providerID)

  return [...ids].map((id) => ({
    id,
    name: names.get(id) ?? id,
    models: models
      .filter((model) => model.providerID === id)
      .map((model) => ({
        id: model.modelID || model.id,
        name: model.name,
        providerID: model.providerID,
        enabled: model.enabled !== false,
      })),
  }))
}
