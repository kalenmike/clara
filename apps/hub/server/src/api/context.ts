import type {
  AdapterInstallOffer,
  AdapterInstallOfferInput,
  AgentInfo,
  PanelInstallManifest,
  PanelThemeCatalog,
} from '@clara/shared-types'
import type { HarnessEventHub } from '../harness/events.ts'
import type { HostMetricsCache } from '../harness/host-metrics.ts'
import type { ServiceControlPaths } from '@clara/service-control'
import type { RunningActivityService } from '../activity/running.ts'
import type { HistoryService } from '../history/service.ts'
import type { RegistryService } from '../registry/registry-service.ts'
import type { RoutingService } from '../routing/service.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { CaseRouteService } from './routes/cases.ts'

/** The live loopback panel listener the tunnel bridge forwards to. */
export type PanelEndpoint = {
  host: string
  port: number
}

/** The lab service that runs next to the engine. */
export type LabEndpoint = {
  url: string
  token?: string
}

/** The local supervisor state and composition files the hub can control. */
export type LocalServiceControl = {
  paths: ServiceControlPaths
  env?: NodeJS.ProcessEnv
  /** The hub runs inside a container and cannot control a host supervisor. */
  containerized?: boolean
}

export type AdapterManifestResult = {
  manifest: PanelInstallManifest
  registryId?: string
  provider?: string
  sourceUrl?: string
  manifestUrl?: string
}

type ThemeFileRequest = {
  registryId: string
  provider: string
  product: string
  version: string
  file: string
}

type ThemeFileResult = {
  bytes: Uint8Array
  contentType: string
  url: string
}

export type ApiDependencies = {
  harness: HarnessManager
  /** Shared host sample cache used by the panel and Running. */
  hostMetrics?: HostMetricsCache
  info: AgentInfo
  startedAt: number
  canAccess: () => boolean
  sessionCount: () => number
  createAdapterPairing?: (input: AdapterInstallOfferInput) => Promise<AdapterInstallOffer>
  adapterManifest?: (kind: string, registryId?: string) => Promise<AdapterManifestResult>
  /** Verified theme catalog and file bytes; only present when a registry exists. */
  themeCatalog?: () => Promise<PanelThemeCatalog>
  themeFile?: (input: ThemeFileRequest) => Promise<ThemeFileResult>
  /**
   * Resolved lazily because the API app is created before the panel server
   * starts, and the panel may be disabled or fail to bind.
   */
  panel?: () => PanelEndpoint | undefined
  /** Resolved lazily; the lab service may be started after the hub. */
  lab?: () => LabEndpoint | undefined
  /** Local supervisor control and composition paths shared by Lab and orchestration. */
  labService?: () => LocalServiceControl | undefined
  /** Resolved lazily; the runtime controller builds the Case service after the API. */
  cases?: () => CaseRouteService | undefined
  /** Resolved lazily; the runtime builds the shared event hub after the API app. */
  events?: () => HarnessEventHub | undefined
  /** Resolved lazily; the runtime tracks running tools after the API app is built. */
  running?: () => RunningActivityService | undefined
  /** Resolved lazily; the runtime builds the history coordinator after the API app. */
  history?: () => HistoryService | undefined
  /** Resolved lazily; the hub registry service is shared with the panel facade. */
  registry?: () => RegistryService | undefined
  /** Resolved lazily; the hub routing service owns engine access. */
  routing?: () => RoutingService | undefined
  log: (message: string, detail?: unknown) => void
}

export type ApiApp = {
  fetch: (request: Request) => Promise<Response>
  openapi: () => Promise<Record<string, unknown>>
}

export type ApiVariables = {
  authenticated: boolean
}

export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    if (details !== undefined) this.details = details
  }
}
