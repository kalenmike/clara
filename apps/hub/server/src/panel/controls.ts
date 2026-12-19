import {
  claraModelListOutputSchema,
  claraProviderListOutputSchema,
  type ClaraModel,
  type ClaraProvider,
} from '@clara/api-contract'
import type { ZodType } from 'zod'
import { clientURL, ensureToken } from '@clara/service-control'
import type {
  AdapterInstallOffer,
  AdapterInstallOfferInput,
  PanelCasesCatalog,
  PanelCasesControl,
  PanelCasesUpdate,
  PanelConfigInfo,
  PanelConfigUpdate,
  PanelControls,
  PanelDevicePairingMutationResponse,
  PanelFeatureName,
  PanelHarnessMutationResponse,
  PanelHarnessPairingMutationResponse,
  PanelHarnessTestResult,
  PanelHarnessUpdateResult,
  PanelHistoryClearResponse,
  PanelHistoryUpdate,
  PanelPushStorage,
  PanelRelayMutationResponse,
  PanelRelayUpdate,
  PanelRoutingCatalog,
  PanelRoutingControl as PanelRoutingSettings,
  PanelRoutingScope,
  PanelRoutingScopeType,
  PanelRoutingUpdate,
  PanelSshLinkInput,
  PanelSshLinkList,
  PanelSshLinkLogsResponse,
  PanelSshLinkResponse,
  PanelSshLinkUpdate,
  PanelSyncUpdate,
} from '@clara/shared-types'
import type { HarnessManager } from '../harness/manager.ts'
import { HarnessOfflineError, type HarnessConnection } from '../harness/types.ts'
import type { CasesSettings } from '../store/settings.ts'

/**
 * The mutation surface of the panel API. The read snapshot stays on
 * `PanelDataSource`; keeping writes behind this small interface prevents the
 * panel from reaching into controllers or the database directly.
 */
export type PanelControlService = {
  controls: () => PanelControls
  setFeature: (feature: PanelFeatureName, enabled: boolean) => Promise<PanelControls>
  setStopped: (stopped: boolean) => Promise<PanelControls>
  setMonitoring: (enabled: boolean) => Promise<PanelControls>
  setSync: (update: PanelSyncUpdate) => Promise<PanelControls>
  setOrchestration: (enabled: boolean) => Promise<PanelControls>
  setHistory: (update: boolean | PanelHistoryUpdate) => Promise<PanelControls>
  clearHistory: (threadID?: string) => Promise<PanelHistoryClearResponse>
  reloadPushStorage: () => PanelPushStorage
  resetPushStorage: () => PanelPushStorage
  updateConfig: (update: PanelConfigUpdate) => Promise<PanelConfigInfo>
  updateRelay: (update: PanelRelayUpdate) => Promise<PanelRelayMutationResponse>
  clearRelay: () => Promise<PanelRelayMutationResponse>
  regenerateRelayRoom: () => Promise<PanelRelayMutationResponse>
  createDevicePairing: (value: unknown) => Promise<PanelDevicePairingMutationResponse>
  cancelDevicePairing: (id: string) => void
  createHarnessPairing: (value: unknown) => Promise<PanelHarnessPairingMutationResponse>
  createAdapterPairing: (input: AdapterInstallOfferInput) => Promise<AdapterInstallOffer>
  cancelHarnessPairing: (id: string) => Promise<void>
  testHarness: (id: string) => Promise<PanelHarnessTestResult>
  updateHarness: (id: string) => Promise<PanelHarnessUpdateResult>
  setHarnessOfflineAlerts: (id: string, enabled: boolean) => Promise<PanelHarnessMutationResponse>
  deleteHarness: (id: string) => Promise<PanelHarnessMutationResponse>
  forgetHarness: (id: string) => Promise<PanelHarnessMutationResponse>
  revokeDevice: (id: string) => { id: string } | undefined
  setDeviceAlias: (
    id: string,
    alias: string | null
  ) => { id: string; alias: string | null } | undefined
  purgeDevice: (id: string) => { id: string } | undefined
  /** Hub-owned SSH reverse-forward host links, when this hub supports them. */
  sshLinks?: PanelSshLinkControl
}

export type PanelSshLinkLogQuery = {
  source?: 'link' | 'adapter'
  harnessId?: string
  limit?: number
}

/**
 * The SSH host link surface exposed to the panel. Each method returns the
 * current panel shape, so the panel never reads supervisor internals directly.
 */
export type PanelSshLinkControl = {
  list: () => PanelSshLinkList
  create: (input: PanelSshLinkInput) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  update: (
    id: string,
    update: PanelSshLinkUpdate
  ) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  remove: (id: string) => Promise<{ ok: true }> | { ok: true }
  open: (id: string) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  close: (id: string) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  refresh: (id: string) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  startAdapter: (
    id: string,
    harnessId: string
  ) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  stopAdapter: (
    id: string,
    harnessId: string
  ) => Promise<PanelSshLinkResponse> | PanelSshLinkResponse
  logs: (
    id: string,
    query: PanelSshLinkLogQuery
  ) => Promise<PanelSshLinkLogsResponse> | PanelSshLinkLogsResponse
}

/**
 * The Case settings surface. The hub owns the settings store and the adapter
 * catalog, so the panel server only sees this small interface. A hub built
 * without Case management leaves it out and the routes answer 503.
 */
export type PanelCaseControl = {
  /** Read the settings the panel snapshot should show. */
  read: () => PanelCasesControl
  /** Persist a validated partial edit and return the new settings. */
  update: (update: PanelCasesUpdate) => Promise<PanelCasesControl>
  /** Load the provider/model catalog for one adapter, on demand. */
  catalog: (adapterId: string) => Promise<PanelCasesCatalog>
}

/**
 * The engine routing surface. The hub owns the engine token, so the panel
 * server never talks to the engine directly. A hub whose engine is unavailable
 * still exposes this surface; each call reports the failure as a control error.
 */
export type PanelRoutingControl = {
  /** Read the workspace defaults and every scoped override. */
  read: () => Promise<PanelRoutingSettings>
  /** Persist one scope selection; an empty selection clears the row. */
  update: (update: PanelRoutingUpdate) => Promise<PanelRoutingSettings>
  /** Load the provider/model catalog for one online harness kind. */
  catalog: (adapterId: string) => Promise<PanelRoutingCatalog>
  /** Clear one scope, or the workspace row when no id is given. */
  clear: (scopeType: PanelRoutingScopeType, scopeId?: string) => Promise<PanelRoutingSettings>
}

type PanelCaseSettingsReader = {
  getCases: () => CasesSettings
  updateCases: (patch: Partial<CasesSettings>) => unknown
}

export type PanelCaseHarness = Pick<HarnessManager, 'listAll' | 'requestFor'>

type CreatePanelCaseControlOptions = {
  settings: PanelCaseSettingsReader
  /** The paired harness manager used to load provider/model catalogs. */
  harness?: PanelCaseHarness
  /** A warning raised by the Case service when its configured target failed. */
  warning?: () => string | undefined
  /** Called after Case settings change, so the hub can refresh its live state. */
  onUpdate?: () => void
}

export type PanelControlFailure = {
  status: number
  code: string
  message: string
}

/** A control error the panel can return without turning it into a 500. */
export class PanelControlError extends Error implements PanelControlFailure {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'PanelControlError'
    this.status = status
    this.code = code
  }
}

export function readControlFailure(cause: unknown): PanelControlFailure | undefined {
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

const CATALOG_TIMEOUT_MS = 8_000

/** Map the hub's Case settings into the panel's read shape. */
function panelCasesFromSettings(settings: CasesSettings, warning?: string): PanelCasesControl {
  return {
    enabled: settings.enabled,
    target: settings.target,
    adapterId: settings.adapterId,
    provider: settings.provider,
    model: settings.model,
    userTurnThreshold: settings.userTurnThreshold,
    assistantMessageInterval: settings.assistantMessageInterval,
    minSummaryIntervalMs: settings.minSummaryIntervalMs,
    ...(warning ? { warning } : {}),
  }
}

/**
 * Build the optional Case control the hub hands to the panel server. Catalog
 * loads stay on demand so the five-second status snapshot never carries them.
 */
export function createPanelCaseControl(options: CreatePanelCaseControlOptions): PanelCaseControl {
  const read = (): PanelCasesControl =>
    panelCasesFromSettings(options.settings.getCases(), options.warning?.())

  return {
    read,
    update: async (update) => {
      options.settings.updateCases(update)
      options.onUpdate?.()
      return read()
    },
    catalog: async (adapterId) => {
      const harness = options.harness
      if (!harness) {
        throw new PanelControlError(
          503,
          'cases_unavailable',
          'Case management is unavailable on this hub'
        )
      }

      const connection = findCaseAdapter(harness.listAll(), adapterId)
      if (!connection) {
        throw new PanelControlError(
          404,
          'adapter_not_found',
          'That adapter is not paired with this hub'
        )
      }
      if (!connection.online) {
        throw new PanelControlError(
          503,
          'adapter_offline',
          'That adapter is offline; reconnect it to load models'
        )
      }

      const catalog = await loadHarnessCatalog(harness, connection)
      return { adapterId, providers: buildCatalogProviders(catalog.providers, catalog.models) }
    },
  }
}

type CreatePanelRoutingControlOptions = {
  /** The paired harness manager used to load provider/model catalogs. */
  harness?: PanelCaseHarness
  /** True while the engine is reachable; a disabled engine answers 503. */
  available?: () => boolean
  /** Called after routing changes, so the hub can refresh compiled plans. */
  onUpdate?: () => void
}

const ROUTING_TIMEOUT_MS = 5_000
const ROUTING_SCOPE_TYPES: PanelRoutingScopeType[] = [
  'workspace',
  'space',
  'project',
  'package',
  'pipeline',
  'step',
]

/**
 * Build the engine routing control the hub hands to the panel server. Every
 * call contacts the loopback engine with the hub's token; the panel browser
 * never sees that token. Selection mapping converts the engine's snake_case
 * rows into the camelCase panel shape.
 */
export function createPanelRoutingControl(
  options: CreatePanelRoutingControlOptions
): PanelRoutingControl {
  const unavailable = (): PanelControlError =>
    new PanelControlError(
      503,
      'routing_unavailable',
      'Engine routing is unavailable until orchestration is running'
    )

  const requireAvailable = (): void => {
    if (options.available && !options.available()) throw unavailable()
  }

  const read = async (): Promise<PanelRoutingSettings> => {
    requireAvailable()
    const value = await engineJSON('/v1/routing')
    return panelRoutingFromEngine(value)
  }

  const update = async (patch: PanelRoutingUpdate): Promise<PanelRoutingSettings> => {
    requireAvailable()
    if (!ROUTING_SCOPE_TYPES.includes(patch.scopeType)) {
      throw new PanelControlError(
        400,
        'invalid_scope',
        `scopeType must be one of ${ROUTING_SCOPE_TYPES.join(', ')}`
      )
    }
    if (patch.scopeType !== 'workspace' && !patch.scopeId?.trim()) {
      throw new PanelControlError(
        400,
        'scope_id_required',
        'A scope id is required for every routing scope except workspace'
      )
    }
    const body = {
      ...(patch.workspace?.trim() ? { workspace: patch.workspace.trim() } : {}),
      scope_type: patch.scopeType,
      ...(patch.scopeId?.trim() ? { scope_id: patch.scopeId.trim() } : {}),
      ...(patch.adapter?.trim() ? { adapter: patch.adapter.trim() } : {}),
      ...(patch.provider?.trim() ? { provider: patch.provider.trim() } : {}),
      ...(patch.model?.trim() ? { model: patch.model.trim() } : {}),
    }
    const value = await engineJSON('/v1/routing', {
      method: 'PUT',
      body: JSON.stringify(body),
    })
    options.onUpdate?.()
    return panelRoutingFromEngine(value)
  }

  return {
    read,
    update,
    clear: (scopeType, scopeId) =>
      update({
        scopeType,
        ...(scopeType !== 'workspace' && scopeId ? { scopeId } : {}),
      }),
    catalog: async (adapterId) => {
      requireAvailable()
      const harness = options.harness
      if (!harness) throw unavailable()

      const kind = adapterId.trim()
      if (!kind) {
        throw new PanelControlError(400, 'invalid_adapter', 'A harness kind is required')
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
    },
  }
}

type EngineRoutingResponse = {
  workspace?: unknown
  scopes?: unknown
}

async function engineJSON(path: string, init?: RequestInit): Promise<unknown> {
  let token: string
  try {
    token = ensureToken()
  } catch (cause) {
    throw new PanelControlError(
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
      throw new PanelControlError(
        502,
        'routing_failed',
        `The engine answered ${response.status} for ${path}`
      )
    }
    return await response.json()
  } catch (cause) {
    if (cause instanceof PanelControlError) throw cause
    throw new PanelControlError(
      503,
      'routing_unreachable',
      'The engine is not reachable; start orchestration from the panel and try again'
    )
  } finally {
    clearTimeout(timer)
  }
}

function panelRoutingFromEngine(value: unknown): PanelRoutingSettings {
  if (!value || typeof value !== 'object') {
    throw new PanelControlError(502, 'routing_invalid', 'The engine returned invalid routing data')
  }
  const response = value as EngineRoutingResponse
  if (typeof response.workspace !== 'string') {
    throw new PanelControlError(502, 'routing_invalid', 'The engine returned invalid routing data')
  }
  const scopes = Array.isArray(response.scopes)
    ? response.scopes
        .map(panelRoutingScope)
        .filter((scope): scope is PanelRoutingScope => scope !== undefined)
    : []
  return { workspace: response.workspace, scopes }
}

function panelRoutingScope(value: unknown): PanelRoutingScope | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  if (!isPanelRoutingScopeType(row.scope_type)) return undefined
  return {
    scopeType: row.scope_type,
    scopeId: typeof row.scope_id === 'string' ? row.scope_id : '',
    adapter: typeof row.adapter === 'string' ? row.adapter : '',
    provider: typeof row.provider === 'string' ? row.provider : '',
    model: typeof row.model === 'string' ? row.model : '',
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
  }
}

function isPanelRoutingScopeType(value: unknown): value is PanelRoutingScopeType {
  return (
    value === 'workspace' ||
    value === 'space' ||
    value === 'project' ||
    value === 'package' ||
    value === 'pipeline' ||
    value === 'step'
  )
}

type HarnessCatalog = {
  providers: ClaraProvider[]
  models: ClaraModel[]
}

/** Load and validate one online adapter's provider and model lists. */
async function loadHarnessCatalog(
  harness: PanelCaseHarness,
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
      throw new PanelControlError(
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
    if (cause instanceof PanelControlError) throw cause
    if (cause instanceof HarnessOfflineError) {
      throw new PanelControlError(
        503,
        'adapter_offline',
        'That adapter went offline while loading models'
      )
    }
    throw new PanelControlError(502, 'catalog_failed', 'Could not load the adapter model catalog')
  } finally {
    clearTimeout(timer)
  }
}

function findCaseAdapter(
  connections: HarnessConnection[],
  adapterId: string
): HarnessConnection | undefined {
  const value = adapterId.trim()
  if (!value) return undefined
  return connections.find(
    (connection) =>
      connection.adapterId === value || connection.harnessId === value || connection.id === value
  )
}

function parseCatalog<T>(schema: ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new PanelControlError(502, 'catalog_invalid', `The adapter returned an invalid ${label}`)
  }
  return result.data
}

function buildCatalogProviders(
  providers: ClaraProvider[],
  models: ClaraModel[]
): PanelCasesCatalog['providers'] {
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
