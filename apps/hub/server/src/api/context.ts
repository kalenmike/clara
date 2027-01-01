import type {
  ClaraDeviceAliasResponse,
  ClaraDeviceMutationResponse,
  ClaraDevicePairingRequest,
  ClaraDevicePairingResponse,
  ClaraDevicesRevokeAllResponse,
  ClaraHubConfigInfo,
  ClaraHubConfigUpdate,
  ClaraHubControls,
  ClaraHubFeatureName,
  ClaraHubHistoryUpdate,
  ClaraHubPushStorage,
  ClaraHubRelayMutationResponse,
  ClaraHubRelayUpdate,
  ClaraHubSnoozeSettings,
  ClaraHubYoloSettings,
  ClaraHubThreadResumeSettings,
  ClaraHubSyncUpdate,
  ClaraThreadMonitorQuery,
  ClaraThreadMonitorResponse,
  ClaraHubLogs,
  ClaraHubStatus,
  ClaraHarnessRunnerAction,
  ClaraHarnessRunnerDetails,
  ClaraHarnessRunnerStatus,
  ClaraRunnerLogsResponse,
} from '@clara/api-contract'
import type { Hono } from 'hono'
import type {
  AdapterInstallOffer,
  AdapterInstallOfferInput,
  AgentInfo,
  PanelHarnessMutationResponse,
  PanelHarnessTestResult,
  PanelHarnessUpdateResult,
  PanelInstallManifest,
  PanelOrchestrationControl,
  PanelThemeCatalog,
} from '@clara/shared-types'
import type { HarnessEventHub } from '../harness/events.ts'
import type { HostMetricsCache } from '../harness/host-metrics.ts'
import type { ClientStatusSource } from '../client-status.ts'
import type { DeviceStatusSource } from '../hub/devices.ts'
import type { ServiceControlPaths } from '@clara/service-control'
import type { RunningActivityService } from '../activity/running.ts'
import type { HistoryService } from '../history/service.ts'
import type { RegistryService } from '../registry/registry-service.ts'
import type { RoutingService } from '../routing/service.ts'
import type { AdapterLifecycleService } from '../harness/lifecycle-service.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { PanelAuth } from '../panel/auth.ts'
import type { CaseService } from '../cases/service.ts'
import type { InstallService } from '../panel/install-service.ts'
import type { SshLinkService } from '../ssh/service.ts'
import type { HostActionService } from '../host/actions.ts'
import type { VoiceService } from '../voice/service.ts'
import type { ThreadResumeService } from '../threads/resume.ts'
import type { ThreadNotesStore } from '../threads/notes.ts'
import type { ThreadStarsStore } from '../threads/stars.ts'
import type { ModelFavoritesStore } from '../models/favorites.ts'
import type { UsageReminderService } from '../usage/reminders.ts'

/**
 * The private loopback panel backend validates its launch token and sets this
 * marker after stripping any client-supplied copy. Local HTTP and E2EE requests
 * strip it too, so only the trusted internal host can authenticate with it.
 */
export const TRUSTED_API_HEADER = 'x-clara-panel-internal'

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

/** The hub-owned read model behind `/v1/status` and `/v1/logs`. */
export type HubStatusSource = {
  status: () => Promise<ClaraHubStatus>
  logs: () => Promise<ClaraHubLogs>
}

/**
 * The client, device, and pairing surface behind `/v1/clients`, `/v1/devices`,
 * and the adapter pairing canceller. Every field is optional so an embedding
 * can expose only the routes it supports; the real hub wires all of them.
 */
export type AccessDependencies = {
  /** Live browser client status source, including devices and traffic state. */
  clientStatus?: () => ClientStatusSource | undefined
  /** Live device list source with sessions used to count online connections. */
  deviceStatus?: () => DeviceStatusSource | undefined
  createDevicePairing?: (input: ClaraDevicePairingRequest) => Promise<ClaraDevicePairingResponse>
  cancelDevicePairing?: (id: string) => void
  setDeviceAlias?: (id: string, alias: string | null) => ClaraDeviceAliasResponse | undefined
  revokeDevice?: (id: string) => ClaraDeviceMutationResponse | undefined
  purgeDevice?: (id: string) => ClaraDeviceMutationResponse | undefined
  revokeAllDevices?: () => ClaraDevicesRevokeAllResponse
  cancelAdapterPairing?: (id: string) => Promise<void>
}

/** Harness management actions owned by the runtime controller. */
export type HarnessControlSource = {
  testHarness: (id: string) => Promise<PanelHarnessTestResult>
  updateHarness: (id: string) => Promise<PanelHarnessUpdateResult>
  harnessRunner: (id: string) => Promise<ClaraHarnessRunnerStatus>
  harnessRunnerAction: (
    id: string,
    action: ClaraHarnessRunnerAction
  ) => Promise<ClaraHarnessRunnerStatus>
  harnessRunnerDetails: (id: string) => Promise<ClaraHarnessRunnerDetails>
  stopHarnessRunnerWorkspace: (id: string, workspace: string) => Promise<ClaraHarnessRunnerDetails>
  harnessRunnerLogs: (id: string, tail?: number) => Promise<ClaraRunnerLogsResponse>
  setHarnessOfflineAlerts: (id: string, enabled: boolean) => Promise<PanelHarnessMutationResponse>
  forgetHarness: (id: string) => Promise<PanelHarnessMutationResponse>
  deleteHarness: (id: string) => Promise<PanelHarnessMutationResponse>
}

/** Orchestration read/control surface owned by the runtime controller. */
type OrchestrationControlSource = {
  read: () => PanelOrchestrationControl
  update: (enabled: boolean) => Promise<PanelOrchestrationControl>
}

/** Hub-wide connection, transport, and panel feature controls. */
export type HubControlsSource = {
  read: () => ClaraHubControls
  readConfig: () => ClaraHubConfigInfo
  setFeature: (feature: ClaraHubFeatureName, enabled: boolean) => Promise<ClaraHubControls>
  setStopped: (stopped: boolean) => Promise<ClaraHubControls>
  setMonitoring: (enabled: boolean) => Promise<ClaraHubControls>
  setSync: (update: ClaraHubSyncUpdate) => Promise<ClaraHubControls>
  updateConfig: (update: ClaraHubConfigUpdate) => Promise<ClaraHubConfigInfo>
  updateRelay: (update: ClaraHubRelayUpdate) => Promise<ClaraHubRelayMutationResponse>
  clearRelay: () => Promise<ClaraHubRelayMutationResponse>
  regenerateRelayRoom: () => Promise<ClaraHubRelayMutationResponse>
  reloadPushStorage: () => ClaraHubPushStorage
  resetPushStorage: () => ClaraHubPushStorage
  setHistory: (update: ClaraHubHistoryUpdate) => Promise<ClaraHubControls>
}

/** Hub-wide snooze length. */
type HubSnoozeSource = {
  read: () => ClaraHubSnoozeSettings
  update: (settings: ClaraHubSnoozeSettings) => ClaraHubSnoozeSettings
}

/** Hub-wide automatic permission approval. */
type HubYoloSource = {
  read: () => ClaraHubYoloSettings
  update: (settings: ClaraHubYoloSettings) => ClaraHubYoloSettings
}

/** Hub-wide choice to resume threads cut off by an outage. */
type HubThreadResumeSource = {
  read: () => ClaraHubThreadResumeSettings
  update: (settings: ClaraHubThreadResumeSettings) => ClaraHubThreadResumeSettings
}

/** Cross-harness read-only thread monitor. */
export type HubThreadMonitorSource = {
  load: (
    query: ClaraThreadMonitorQuery,
    signal?: AbortSignal
  ) => Promise<ClaraThreadMonitorResponse>
}

/** Optional Cloudflare deployment routes registered only when the feature is built. */
export type CloudflareRouteRegistrar = {
  registerRoutes: (app: Hono<{ Variables: ApiVariables }>) => void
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
  /** Hub client, device, and pairing controls. */
  access?: AccessDependencies
  adapterManifest?: (kind: string, registryId?: string) => Promise<AdapterManifestResult>
  /** Hub-owned adapter install info, targets, and server-side jobs. */
  install?: () => InstallService | undefined
  /** Hub-owned SSH reverse-forward host links. */
  sshLinks?: () => SshLinkService | undefined
  /** Harness test/update/forget/delete controls. */
  harnessControl?: () => HarnessControlSource | undefined
  /** Local orchestration state and toggle. */
  orchestration?: () => OrchestrationControlSource | undefined
  /** Remaining hub-wide controls, config, relay, push, sync, history, and monitoring. */
  hubControls?: () => HubControlsSource | undefined
  /** How long a snoozed thread stays snoozed. */
  snooze?: () => HubSnoozeSource | undefined
  /** Approve every permission request without asking. */
  yolo?: () => HubYoloSource | undefined
  /** Whether threads cut off by an outage resume. */
  threadResume?: () => HubThreadResumeSource | undefined
  /** Tracks unsettled runs; present only with a database. */
  threadRuns?: () => ThreadResumeService | undefined
  /** Cross-harness thread monitor read source. */
  threadMonitor?: () => HubThreadMonitorSource | undefined
  /** Optional Cloudflare deployment API routes, present only when the feature is built. */
  cloudflare?: () => CloudflareRouteRegistrar | undefined
  /** Allowlisted host-local CLI operations for services, interfaces, and runners. */
  hostActions?: () => HostActionService | undefined
  /** Requested lifecycle for adapters the hub can start and stop locally. */
  adapterLifecycle?: () => AdapterLifecycleService | undefined
  /** Hub-owned local speech backend capabilities and streaming speech sessions. */
  voice?: () => VoiceService | undefined
  /** Verified theme catalog and file bytes; only present when a registry exists. */
  themeCatalog?: () => Promise<PanelThemeCatalog>
  themeFile?: (input: ThemeFileRequest) => Promise<ThemeFileResult>
  /** Resolved lazily; the lab service may be started after the hub. */
  lab?: () => LabEndpoint | undefined
  /** Local supervisor control and composition paths shared by Lab and orchestration. */
  labService?: () => LocalServiceControl | undefined
  /** Hub-owned Cases, built from the same database as the rest of the hub. */
  cases?: () => CaseService | undefined
  /** Resolved lazily; the runtime builds the shared event hub after the API app. */
  events?: () => HarnessEventHub | undefined
  /** Resolved lazily; the runtime tracks running tools after the API app is built. */
  running?: () => RunningActivityService | undefined
  /** Resolved lazily; the runtime builds the history coordinator after the API app. */
  history?: () => HistoryService | undefined
  /** Hub-owned plain-text notes linked to each thread. */
  threadNotes?: () => ThreadNotesStore | undefined
  /** Hub-owned message stars for each thread. */
  threadStars?: () => ThreadStarsStore | undefined
  /** Hub-owned favorite models shared by every paired client. */
  modelFavorites?: () => ModelFavoritesStore | undefined
  /** Hub-scheduled reminders for exhausted plan limits. */
  usageReminders?: () => UsageReminderService | undefined
  /** Resolved lazily; the hub registry service is shared with the panel facade. */
  registry?: () => RegistryService | undefined
  /** Resolved lazily; the hub routing service owns engine access. */
  routing?: () => RoutingService | undefined
  /** The shared panel owner/session store used by the hub API and panel facade. */
  panelAuth?: () => PanelAuth | undefined
  /** Resolved lazily; the status service is built after the controller. */
  hubStatus?: () => HubStatusSource | undefined
  /** Starts the hub transports after the first owner account is created. */
  onPanelSetupComplete?: () => Promise<void> | void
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
