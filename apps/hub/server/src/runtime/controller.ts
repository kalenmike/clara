import {
  ENROLLMENT_GRANT_TTL_SECONDS,
  HARNESS_PAIRING_CODE_PREFIX,
  PAIRING_CODE_PREFIX,
  PROTOCOL_VERSION,
  buildPairingUrl,
  createRelayGrant,
  encodeHarnessPairingCode,
  encodePairingCode,
  isAdapterUpdateAvailable,
  type HarnessPairingPayload,
} from '@clara/shared-types'
import { isHarnessInfo } from '@clara/harness-protocol'
import type { HarnessInfo } from '@clara/harness-protocol'
import {
  installLabel,
  isAdapterInstallMethod,
  validateHarnessPath,
  validateKind,
  validateOpencodeUrl,
} from '@clara/adapter-install'
import type {
  AdapterInstallMethod,
  AdapterInstallOffer,
  AdapterInstallOfferInput,
  AgentEngineInfo,
  AgentInfo,
  ClaraState,
  LocalAccessMode,
  PanelConfigInfo,
  PanelConfigUpdate,
  PanelControls,
  PanelDevicePairingMutationResponse,
  PanelFeatureControl,
  PanelHarnessMutationResponse,
  PanelHarnessPairingMutationResponse,
  PanelHarnessSetupMode,
  PanelHarnessTestResult,
  PanelHarnessUpdateResult,
  PanelHistoryClearResponse,
  PanelHistoryUpdate,
  PanelLocalAddress,
  PanelOrchestrationControl,
  PanelPushStorage,
  PanelRelayMutationResponse,
  PanelRelayUpdate,
  PanelSyncUpdate,
} from '@clara/shared-types'
import {
  baseURL,
  clientURL,
  ensureToken,
  host as engineBindHost,
  port as enginePort,
  serviceControlPaths,
} from '@clara/service-control'
import type { WebSocket } from 'ws'
import { HubAccessGate } from '../access/gate.ts'
import { readAccessLimits } from '../access/limits.ts'
import { Agent } from '../agent.ts'
import { createApiApp } from '../api/app.ts'
import { RunningActivityService } from '../activity/running.ts'
import { ThreadSignalProjector } from '../activity/thread-signal-projector.ts'
import type {
  AdapterManifestResult,
  ApiApp,
  ApiDependencies,
  CloudflareRouteRegistrar,
  HubStatusSource,
  HubThreadMonitorSource,
  LabEndpoint,
  LocalServiceControl,
} from '../api/context.ts'
import { CaseService } from '../cases/service.ts'
import type { ClaraDatabase } from '../store/database.ts'
import {
  createRelayRoom,
  defaultPairingBaseUrl,
  isLocalAccessMode,
  normalizePairingBaseUrl,
  normalizeRelayUrl,
  readRelayTarget,
  saveLocalAccess,
  savePairingBaseUrl,
  saveRelayRoom,
  saveRelayTarget,
  type RelayConfig,
  type ServerConfig,
} from '../config.ts'
import type { AdapterLifecycleService } from '../harness/lifecycle-service.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { HostMetricsCache } from '../harness/host-metrics.ts'
import { HarnessEventHub } from '../harness/events.ts'
import {
  readHarnessRunner,
  readHarnessRunnerDetails,
  readHarnessRunnerLogs,
  runHarnessRunnerAction,
  stopHarnessRunnerWorkspace,
} from '../harness/runner-control.ts'
import { HistoryService } from '../history/service.ts'
import { ThreadNotesStore } from '../threads/notes.ts'
import { publishThreadMetadata } from '../threads/metadata-event.ts'
import { YoloService } from '../permissions/yolo.ts'
import { ThreadResumeService } from '../threads/resume.ts'
import { ThreadRunStore } from '../threads/run-store.ts'
import { SnoozeExpiry } from '../threads/snooze-expiry.ts'
import { createThreadDeletionService, type ThreadDeletionService } from '../threads/deletions.ts'
import { ThreadStarsStore } from '../threads/stars.ts'
import { ModelFavoritesStore } from '../models/favorites.ts'
import { ScheduledJobScheduler } from '../jobs/scheduler.ts'
import { ScheduledJobStore } from '../jobs/store.ts'
import { UsageReminderService } from '../usage/reminders.ts'
import { readAdapterPlanUsage } from '../usage/read.ts'
import { HarnessOfflineError, HarnessValidationError } from '../harness/types.ts'
import { broadcast, LocalTransport } from '../local-server.ts'
import { PanelControlError } from '../panel/controls.ts'
import { RoutingService } from '../routing/service.ts'
import { toPanelHarnessTest } from '../panel/harness.ts'
import { harnessMutation } from './harness-mutation.ts'
import type { InstallService } from '../panel/install-service.ts'
import type { HostActionService } from '../host/actions.ts'
import type { VoiceService } from '../voice/service.ts'
import type { RegistryService } from '../registry/registry-service.ts'
import type { SshLinkService } from '../ssh/service.ts'
import { createPairingPayload, pairingLinkBase, relayWsUrl } from '../pairing.ts'
import { panelConfigInfo } from '../hub/status.ts'
import type { PanelAuth } from '../panel/auth.ts'
import { PushMonitor } from '../push/monitor.ts'
import type { PushService } from '../push/service.ts'
import {
  DEFAULT_VAPID_SUBJECT,
  isValidVapidSubject,
  normalizeVapidSubject,
  readVapidSubject,
  saveVapidSubject,
  validateVapidSubject,
} from '../push/vapid.ts'
import { RelayClient, type RelayStatus } from '../relay-client.ts'
import type { ClientStorageStore } from '../store/client-storage.ts'
import { DeviceStoreError, type DeviceInfo, type DeviceStore } from '../store/devices.ts'
import {
  forgetRelayCredentials,
  saveRelayCredentials,
  type RelayCredentials,
} from '../store/relay.ts'
import type { SecretKeyInfo } from '../store/secret-key.ts'
import { FEATURE_NAMES, type FeatureName, type SettingsStore } from '../store/settings.ts'
import { TrafficMeter } from '../traffic.ts'
import {
  buildLocalAddresses,
  containerAddress,
  dockerBridgeAddresses,
  formatHost,
  lanAddresses,
  localBindHosts as computeLocalBindHosts,
} from './addresses.ts'
import {
  readOrchestrationControl,
  startOrchestration,
  stopOrchestration,
} from '../orchestration/service.ts'

export type ControllerOptions = {
  config: ServerConfig
  harness: HarnessManager
  /** Shared adapter host sample cache; Running falls back to its own when absent. */
  hostMetrics?: HostMetricsCache
  info: AgentInfo
  settings: SettingsStore
  install?: InstallService
  registry?: RegistryService
  sync?: ClientStorageStore
  push?: PushService
  pushError?: string
  /** Hub-owned Case records and summaries. */
  database?: ClaraDatabase
  devices: DeviceStore
  startedAt: number
  apiToken: string
  secretKey?: SecretKeyInfo
  /** The lab service that runs next to the engine. */
  lab?: () => LabEndpoint | undefined
  /** Local supervisor control and composition paths shared by Lab and orchestration. */
  labService?: () => LocalServiceControl | undefined
  /** Hub-owned SSH reverse-forward host links. */
  sshLinks?: SshLinkService
  /** Allowlisted host-local CLI operations exposed by the hub API. */
  hostActions?: HostActionService
  /** Requested lifecycle for hub-local adapters. */
  adapterLifecycle?: AdapterLifecycleService
  /** Hub-owned local speech backend capabilities and speech streams. */
  voice?: VoiceService
  /** Shared panel owner/session store for the hub panel auth API. */
  panelAuth?: () => PanelAuth | undefined
  /** Cross-harness read-only thread monitor. */
  threadMonitor?: () => HubThreadMonitorSource | undefined
  /** Optional Cloudflare deployment routes, present only when built in. */
  cloudflare?: () => CloudflareRouteRegistrar | undefined
  /** Resolved lazily; the hub-owned status service is built after the controller. */
  hubStatus?: () => HubStatusSource | undefined
  /** Starts the hub transports after the first owner account is created. */
  onPanelSetupComplete?: () => Promise<void> | void
  /** A panel edit replaced the target, so a managed deployment is now stale. */
  onRelayTargetChanged?: () => void
  /** The local listener started, stopped, or bound a different port. */
  onLocalEndpointChange?: () => void
  log: (message: string, detail?: unknown) => void
}

function adapterSessions(harness: HarnessManager) {
  return {
    pairingToken: (id: string) => harness.pairingToken(id),
    credential: (id: string) => harness.credential(id),
    isActive: (id: string) => harness.credentialActive(id),
    enroll: (
      action: Parameters<HarnessManager['enrollAdapter']>[0],
      pairToken: string,
      transport: Parameters<HarnessManager['enrollAdapter']>[2]
    ) => harness.enrollAdapter(action, pairToken, transport),
    setLive: (
      harnessId: string,
      fetch: (request: Request) => Promise<Response>,
      transport: Parameters<HarnessManager['enrollAdapter']>[2]
    ) => harness.setLive(harnessId, fetch, transport),
    clearLive: (harnessId: string, fetch?: (request: Request) => Promise<Response>) =>
      harness.clearLive(harnessId, fetch),
    setHost: (harnessId: string, host: Parameters<HarnessManager['setHost']>[1]) =>
      harness.setHost(harnessId, host),
  }
}

const FEATURE_ORDER: FeatureName[] = ['opencode', 'local', 'relay', 'push']

const RELAY_TOKENS_MISSING =
  'The relay URL is saved, but the hub token is missing. Save it in the Relay card or the environment.'

/** A relay is only usable when its URL and hub token are present. */
function relayUsable(relay: RelayConfig | undefined): relay is RelayConfig {
  return Boolean(relay?.url && relay.agentToken)
}

/** The Docker network only resolves for a hub that runs as a container. */
function isContainerized(): boolean {
  const value = process.env.CLARA_SERVER_CONTAINER?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}

function lowerIsTrue(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase()
  return normalized === '1' || normalized === 'true' || normalized === 'yes'
}

/**
 * Owns the lifecycle of every outbound transport. Persisted settings are the
 * desired state; the effective state can only be true when the process is not
 * stopped and the transport actually started.
 */
export class RuntimeController {
  private readonly options: ControllerOptions
  /** The SSH host link service, exposed to the panel control surface. */
  readonly sshLinks?: SshLinkService
  /** Hub control plane for engine routing defaults. */
  readonly routing: RoutingService
  private readonly localSockets = new Set<WebSocket>()
  private readonly api: ApiApp
  private readonly access: HubAccessGate
  private readonly adapterSessions: ReturnType<typeof adapterSessions>
  private readonly localAgent: Agent
  private relayAgent?: Agent
  private relayClient?: RelayClient
  private readonly localTransport: LocalTransport
  private readonly localCandidates: { docker: string[]; lan: string[] }
  private readonly harnessEvents: HarnessEventHub
  private readonly runningActivity: RunningActivityService
  private readonly threadSignalProjector: ThreadSignalProjector
  private readonly caseService?: CaseService
  private readonly historyService?: HistoryService
  private readonly threadNotes?: ThreadNotesStore
  private readonly threadStars?: ThreadStarsStore
  private readonly threadDeletions?: ThreadDeletionService
  private readonly modelFavorites?: ModelFavoritesStore
  private readonly snoozeExpiry: SnoozeExpiry
  private readonly yolo: YoloService
  private readonly threadResume?: ThreadResumeService
  private readonly pushMonitor?: PushMonitor
  private pushMonitorRunning = false
  private readonly jobScheduler?: ScheduledJobScheduler
  private readonly usageReminders?: UsageReminderService
  private readonly errors = new Map<FeatureName, string>()
  private readonly trafficMeter: TrafficMeter
  private readonly serviceControl: () => LocalServiceControl | undefined
  private orchestration: PanelOrchestrationControl = {
    desired: false,
    effective: false,
    state: 'stopped',
    url: baseURL(),
  }
  private orchestrationError: string | undefined
  private orchestrationTimer?: NodeJS.Timeout
  private harnessUnsubscribe?: () => void

  constructor(options: ControllerOptions) {
    this.options = options
    this.sshLinks = options.sshLinks
    if (options.database) this.threadNotes = new ThreadNotesStore(options.database)
    if (options.database) this.threadStars = new ThreadStarsStore(options.database)
    if (options.database) this.modelFavorites = new ModelFavoritesStore(options.database)
    const { config } = options
    const serviceControl: () => LocalServiceControl | undefined =
      options.labService ??
      (() => ({
        paths: serviceControlPaths({
          configDir: config.configDir,
          dataDir: config.dataDir,
        }),
        env: process.env,
        containerized:
          isContainerized() ||
          lowerIsTrue(process.env.CLARA_ENGINE_CONTAINER) ||
          lowerIsTrue(process.env.CLARA_ORCHESTRATION_CONTAINER),
      }))
    this.serviceControl = serviceControl
    this.routing = new RoutingService({
      harness: options.harness,
      available: () => this.orchestration.effective,
      log: options.log,
    })
    this.trafficMeter = new TrafficMeter({ enabled: options.settings.getMonitoring() })
    const sync = options.settings.getSync()
    options.info.syncEnabled = sync.enabled
    options.info.syncIntervalMs = sync.intervalMs
    options.info.orchestration = false

    const apiDeps: ApiDependencies = {
      harness: options.harness,
      ...(options.hostMetrics ? { hostMetrics: options.hostMetrics } : {}),
      info: options.info,
      startedAt: options.startedAt,
      canAccess: () => this.canProxy(),
      sessionCount: () => this.localAgent.sessionCount,
      createAdapterPairing: (input) => this.createAdapterPairing(input),
      access: {
        clientStatus: () => ({
          localSessions: (now) => this.localAgent.getSnapshot(now),
          relaySessions: (now) => this.relayAgent?.getSnapshot(now) ?? [],
          devices: () => this.devices(),
          trafficEnabled: () => this.trafficMeter.enabled,
        }),
        deviceStatus: () => ({
          devices: () => this.devices(),
          localSessions: (now) => this.localAgent.getSnapshot(now),
          relaySessions: (now) => this.relayAgent?.getSnapshot(now) ?? [],
        }),
        createDevicePairing: async (input) => {
          const response = await this.createDevicePairing(input)
          return { pairing: response.pairing }
        },
        cancelDevicePairing: (id) => this.cancelDevicePairing(id),
        setDeviceAlias: (id, alias) => this.setDeviceAlias(id, alias),
        revokeDevice: (id) => {
          const device = this.revokeDevice(id)
          return device ? { id: device.id } : undefined
        },
        purgeDevice: (id) => {
          const device = this.purgeDevice(id)
          return device ? { id: device.id } : undefined
        },
        revokeAllDevices: () => this.revokeAllDevices(),
        cancelAdapterPairing: (id) => this.cancelHarnessPairing(id),
      },
      adapterManifest: (kind, registryId) => this.adapterManifest(kind, registryId),
      ...(options.install ? { install: () => options.install } : {}),
      ...(options.sshLinks ? { sshLinks: () => options.sshLinks } : {}),
      harnessControl: () => ({
        testHarness: (id) => this.testHarness(id),
        updateHarness: (id) => this.updateHarness(id),
        harnessRunner: (id) => readHarnessRunner(this.options.harness, id),
        harnessRunnerAction: (id, action) =>
          runHarnessRunnerAction(this.options.harness, id, action),
        harnessRunnerDetails: (id) => readHarnessRunnerDetails(this.options.harness, id),
        stopHarnessRunnerWorkspace: (id, workspace) =>
          stopHarnessRunnerWorkspace(this.options.harness, id, workspace),
        harnessRunnerLogs: (id, tail) => readHarnessRunnerLogs(this.options.harness, id, tail),
        setHarnessOfflineAlerts: (id, enabled) => this.setHarnessOfflineAlerts(id, enabled),
        forgetHarness: (id) => this.forgetHarness(id),
        deleteHarness: (id) => this.deleteHarness(id),
      }),
      orchestration: () => ({
        read: () => this.controls().orchestration,
        update: async (enabled) => {
          await this.setOrchestration(enabled)
          return this.controls().orchestration
        },
      }),
      hubControls: () => ({
        read: () => this.controls(),
        readConfig: () => panelConfigInfo(this.options.config),
        setFeature: (feature, enabled) => this.setFeature(feature, enabled),
        setStopped: (stopped) => this.setStopped(stopped),
        setMonitoring: (enabled) => this.setMonitoring(enabled),
        setSync: (update) => this.setSync(update),
        updateConfig: (update) => this.updateConfig(update),
        updateRelay: (update) => this.updateRelay(update),
        clearRelay: () => this.clearRelay(),
        regenerateRelayRoom: () => this.regenerateRelayRoom(),
        reloadPushStorage: () => this.reloadPushStorage(),
        resetPushStorage: () => this.resetPushStorage(),
        setHistory: (update) => this.setHistory(update),
      }),
      snooze: () => ({
        read: () => ({ durationMs: options.settings.getSnoozeDuration() }),
        update: ({ durationMs }) => {
          options.settings.setSnoozeDuration(durationMs)
          this.snoozeExpiry.sweep()
          return { durationMs }
        },
      }),
      yolo: () => ({
        read: () => ({ enabled: options.settings.getYolo() }),
        update: ({ enabled }) => {
          options.settings.setYolo(enabled)
          options.log(`YOLO turned ${enabled ? 'on' : 'off'}`)
          void this.yolo.sweep()
          return { enabled }
        },
      }),
      threadResume: () => ({
        read: () => ({ enabled: options.settings.getThreadResume() }),
        update: ({ enabled }) => {
          options.settings.setThreadResume(enabled)
          return { enabled }
        },
      }),
      threadRuns: () => this.threadResume,
      ...(options.threadMonitor ? { threadMonitor: options.threadMonitor } : {}),
      ...(options.cloudflare ? { cloudflare: options.cloudflare } : {}),
      ...(options.hostActions ? { hostActions: () => options.hostActions } : {}),
      ...(options.adapterLifecycle ? { adapterLifecycle: () => options.adapterLifecycle } : {}),
      ...(options.voice ? { voice: () => options.voice } : {}),
      routing: () => this.routing,
      registry: () => options.registry,
      ...(options.registry
        ? {
            themeCatalog: () => options.registry!.themeCatalog(),
            themeFile: (input) => options.registry!.themeFile(input),
          }
        : {}),
      ...(options.lab ? { lab: options.lab } : {}),
      ...(options.panelAuth ? { panelAuth: options.panelAuth } : {}),
      ...(options.hubStatus ? { hubStatus: options.hubStatus } : {}),
      ...(options.onPanelSetupComplete
        ? { onPanelSetupComplete: options.onPanelSetupComplete }
        : {}),
      labService: serviceControl,
      events: () => this.harnessEvents,
      running: () => this.runningActivity,
      history: () => this.historyService,
      cases: () => this.caseService,
      threadNotes: () => this.threadNotes,
      threadStars: () => this.threadStars,
      modelFavorites: () => this.modelFavorites,
      usageReminders: () => this.usageReminders,
      log: options.log,
    }
    this.api = createApiApp(apiDeps, { token: options.apiToken })

    this.adapterSessions = adapterSessions(options.harness)
    this.access = new HubAccessGate({
      devices: options.devices,
      adapters: this.adapterSessions,
      limits: readAccessLimits(),
      log: options.log,
      onLimited: () => this.trafficMeter.recordError('limited'),
    })

    this.localAgent = new Agent({
      api: this.api,
      devices: options.devices,
      info: options.info,
      send: (frame) => broadcast(this.localSockets, frame),
      push: options.push,
      sync: options.sync,
      traffic: this.trafficMeter,
      adapters: this.adapterSessions,
      access: this.access,
      engine: this.engineBridge(),
      transport: 'local',
      policy: {
        canPush: () => this.canPush(),
        canSync: () => this.canSync(),
      },
      log: options.log,
    })

    if (config.relay) {
      if (relayUsable(config.relay)) this.createRelayTransport(config.relay)
      else this.errors.set('relay', RELAY_TOKENS_MISSING)
    }

    this.localCandidates = {
      docker: dockerBridgeAddresses(),
      lan: lanAddresses(),
    }

    this.localTransport = new LocalTransport({
      host: config.local.bindHost,
      hosts: config.localBindHosts ?? [config.local.bindHost],
      port: config.local.port,
      agent: this.localAgent,
      api: this.api,
      sockets: this.localSockets,
      onBound: (port) => {
        this.options.config.local.port = port
        this.options.onLocalEndpointChange?.()
      },
      log: options.log,
    })

    this.yolo = new YoloService({
      deps: apiDeps,
      enabled: () => options.settings.getYolo(),
      release: (frame) => this.harnessEvents.publish(frame),
      log: options.log,
    })
    this.harnessEvents = new HarnessEventHub({
      harness: options.harness,
      intercept: (frame) => this.yolo.intercept(frame),
      onOpen: (harnessID) => void this.yolo.sweep(harnessID),
      log: options.log,
    })
    this.threadSignalProjector = new ThreadSignalProjector({
      harness: options.harness,
      events: this.harnessEvents,
      log: options.log,
    })
    this.runningActivity = new RunningActivityService(apiDeps)
    this.runningActivity.start()
    if (options.database) {
      this.threadResume = new ThreadResumeService({
        deps: apiDeps,
        runs: new ThreadRunStore(options.database),
        events: this.harnessEvents,
        enabled: () => options.settings.getThreadResume(),
        log: options.log,
      })
      this.historyService = new HistoryService({
        db: options.database,
        harness: options.harness,
        settings: options.settings,
        events: this.harnessEvents,
        dataDir: options.config.dataDir,
        canAccess: () => this.canProxy(),
        log: options.log,
      })
      this.caseService = new CaseService({
        db: options.database,
        harness: options.harness,
        log: options.log,
      })
      this.threadDeletions = createThreadDeletionService(apiDeps)
    }
    this.snoozeExpiry = new SnoozeExpiry({
      metadata: options.harness.metadata,
      durationMs: () => options.settings.getSnoozeDuration(),
      onWake: ({ publicID, harnessID, threadID }) => {
        // Saved copies keep their own snooze time, so refresh them first.
        this.historyService?.recordThreadDisplay(publicID)
        publishThreadMetadata(this.harnessEvents, options.harness.metadata, harnessID, threadID)
      },
      log: options.log,
    })
    if (options.push) {
      this.pushMonitor = new PushMonitor({
        harness: options.harness,
        push: options.push,
        events: this.harnessEvents,
        isDeskActive: () =>
          this.localAgent.deskHoldActive() || (this.relayAgent?.deskHoldActive() ?? false),
        suppressForOrchestratorClients: (thread) =>
          this.orchestration.effective && thread.metadata?.automation === true,
        log: options.log,
      })
    }
    if (options.database && options.push) {
      const jobs = new ScheduledJobStore(options.database)
      const scheduler = new ScheduledJobScheduler({ store: jobs, log: options.log })
      this.jobScheduler = scheduler
      this.usageReminders = new UsageReminderService({
        db: options.database,
        jobs,
        scheduler,
        push: options.push,
        readUsage: (input, signal) => readAdapterPlanUsage(options.harness, input, signal),
        adapterLabel: (harnessID) => options.harness.connection(harnessID)?.label ?? 'your adapter',
        adapterPresent: (harnessID) => options.harness.connection(harnessID) !== undefined,
        isDeskActive: () =>
          this.localAgent.deskHoldActive() || (this.relayAgent?.deskHoldActive() ?? false),
        notifyLive: (payload) => {
          const state: ClaraState = {
            type: 'notification.alert',
            kind: payload.kind,
            title: payload.title,
            body: payload.body,
            url: payload.url,
            tag: payload.tag,
          }
          return (
            this.localAgent.broadcastClientState(state) +
            (this.relayAgent?.broadcastClientState(state) ?? 0)
          )
        },
        log: options.log,
      })
    }

    this.harnessUnsubscribe = options.harness.subscribe(() => this.onHarnessChanged())
  }

  /**
   * Replace the outbound relay target without restarting the hub process. The
   * panel's Cloudflare deployment uses this after it saves a new relay URL,
   * room, and hub token.
   */
  applyRelayConfig(relay?: RelayConfig): void {
    this.relayClient?.close()
    this.relayAgent?.close()
    this.relayClient = undefined
    this.relayAgent = undefined
    this.errors.delete('relay')

    this.options.config.relay = relay
    this.options.info.room = relay?.room

    const next = relayUsable(relay) ? this.createRelayTransport(relay) : undefined
    if (relay && !relayUsable(relay)) this.errors.set('relay', RELAY_TOKENS_MISSING)
    const shouldRun =
      next !== undefined &&
      this.options.settings.getFeature('relay') &&
      !this.options.settings.getStopped()
    if (shouldRun) next.client.start()

    this.localAgent.broadcastAgentInfo()
    next?.agent.broadcastAgentInfo()
    this.options.log(relay ? `relay target updated (${relay.url})` : 'relay target removed')
  }

  private createRelayTransport(relay: RelayConfig): {
    agent: Agent
    client: RelayClient
  } {
    const options = this.options
    const agent = new Agent({
      api: this.api,
      devices: options.devices,
      info: options.info,
      send: (frame) => this.relayClient?.send(frame),
      push: options.push,
      sync: options.sync,
      traffic: this.trafficMeter,
      adapters: this.adapterSessions,
      access: this.access,
      engine: this.engineBridge(),
      transport: 'relay',
      policy: {
        canPush: () => this.canPush(),
        canSync: () => this.canSync(),
      },
      log: options.log,
    })
    this.relayAgent = agent
    const client = new RelayClient({
      url: relay.url,
      room: relay.room,
      agentToken: relay.agentToken,
      agent,
      log: options.log,
      onStatus: (status) => this.logRelayStatus(status),
    })
    this.relayClient = client
    return { agent, client }
  }

  /** The Hono API app, served by loopback HTTP and the private panel host. */
  get apiApp(): ApiApp {
    return this.api
  }

  get agent(): Agent {
    return this.localAgent
  }

  get relay(): Agent | undefined {
    return this.relayAgent
  }

  get relayTransport(): RelayClient | undefined {
    return this.relayClient
  }

  get push(): PushService | undefined {
    return this.options.push
  }

  get pushError(): string | undefined {
    return this.options.pushError
  }

  get cases(): CaseService | undefined {
    return this.caseService
  }

  /** True while the shared harness event hub is streaming. */
  get eventHubRunning(): boolean {
    return this.harnessEvents.running
  }

  get localConnections(): number {
    return this.localTransport.connections
  }

  /** The bound port, or undefined when the local listener is not running. */
  get localPort(): number | undefined {
    return this.localTransport.active ? this.localTransport.port : undefined
  }

  /**
   * The concrete addresses an adapter can dial. A local desktop always uses
   * loopback; a Docker container or another machine needs a bound bridge or
   * network address.
   */
  get localAddresses(): PanelLocalAddress[] {
    if (!this.localTransport.active) return []
    return buildLocalAddresses({
      access: this.options.config.localAccess ?? 'loopback',
      bindHosts: this.localTransport.hosts,
      port: this.localTransport.port,
      docker: this.localCandidates.docker,
      lan: this.localCandidates.lan,
      ...(this.options.config.localAccess === 'custom' && this.options.config.localCustomHost
        ? { customHost: this.options.config.localCustomHost }
        : {}),
    })
  }

  /** The Docker bridge URL a same-host container should use, when available. */
  get localContainerUrl(): string | undefined {
    return containerAddress(this.localAddresses)?.url
  }

  /**
   * Engine URLs an adapter may try from its own machine. The adapter probes
   * these and falls back to the sealed hub proxy, so a stale or unreachable
   * candidate costs a failed health check, not a broken install.
   */
  private engineDirectURLs(): string[] {
    const port = enginePort()
    const urls = new Set<string>()
    const add = (value: string | undefined): void => {
      const host = value
        ?.trim()
        .replace(/^\[(.*)\]$/, '$1')
        .replace(/\/$/, '')
      if (!host || host === '0.0.0.0' || host === '::') return
      urls.add(/^https?:\/\//i.test(host) ? host : `http://${formatHost(host)}:${port}`)
    }
    const advertised =
      process.env.CLARA_ENGINE_ADVERTISE_URL?.trim() ||
      process.env.CLARA_ORCHESTRATION_ADVERTISE_URL?.trim()
    add(advertised)
    add('127.0.0.1')
    add('host.docker.internal')
    for (const address of this.localAddresses) add(address.host)
    for (const host of lanAddresses()) add(host)
    for (const host of dockerBridgeAddresses()) add(host)
    add(engineBindHost())
    add(this.options.config.local.host)
    return [...urls]
  }

  private engineBridge(): {
    info: () => AgentEngineInfo
    url: () => string
    token: () => string
  } {
    return {
      info: () => {
        const enabled = this.orchestration.effective
        return {
          enabled,
          direct: this.engineDirectURLs(),
          proxy: enabled,
          reachable: enabled,
          ...(enabled ? { token: ensureToken() } : {}),
        }
      },
      url: () => clientURL(),
      token: () => ensureToken(),
    }
  }

  get traffic(): TrafficMeter {
    return this.trafficMeter
  }

  connectedClients(): number {
    const now = Date.now()
    return this.localAgent.getSnapshot(now).length + (this.relayAgent?.getSnapshot(now).length ?? 0)
  }

  devices(): DeviceInfo[] {
    return this.options.devices.listDevices()
  }

  pairedDevices(): number {
    return this.options.devices.countActive()
  }

  /** Change only the panel-facing name; the enrolled label stays immutable. */
  setDeviceAlias(
    id: string,
    alias: string | null
  ): { id: string; alias: string | null } | undefined {
    const device = this.options.devices.setAlias(id, alias)
    if (!device) return undefined
    this.options.log(`device alias updated (${id})`)
    return { id: device.id, alias: device.alias ?? null }
  }

  /** Revoke one device, drop its live sessions, and clear its push routes. */
  revokeDevice(id: string): DeviceInfo | undefined {
    const device = this.options.devices.revokeDevice(id)
    if (!device) return undefined
    this.access.revoke('client', id)
    this.dropPushRoutes(id)
    this.options.log(`device revoked (${id})`)
    return device
  }

  /**
   * Revoke every active device, end its live sessions, and clear stored push
   * routes without requiring a hub restart.
   */
  revokeAllDevices(): { revoked: number } {
    const stored = this.options.devices.listDevices()
    const active = stored.filter((device) => device.revokedAt === undefined)
    const revoked = this.options.devices.revokeAllDevices()
    for (const device of active) this.access.revoke('client', device.id)
    for (const device of stored) this.dropPushRoutes(device.id)
    this.options.log(`revoked ${revoked} device(s)`)
    return { revoked }
  }

  /** Delete a revoked device record and any push routes still tied to it. */
  purgeDevice(id: string): DeviceInfo | undefined {
    let device: DeviceInfo | undefined
    try {
      device = this.options.devices.purgeDevice(id)
    } catch (cause) {
      if (cause instanceof DeviceStoreError) {
        throw new PanelControlError(409, cause.code, cause.message)
      }
      throw cause
    }
    if (!device) return undefined
    this.access.revoke('client', id)
    this.dropPushRoutes(id)
    this.options.log(`device record deleted (${id})`)
    return device
  }

  /**
   * Revoking a device must succeed even when the subscriptions file is
   * unreadable. The stale route is harmless until the operator resets storage.
   */
  private dropPushRoutes(id: string): void {
    try {
      this.options.push?.removeByDevice(id)
    } catch (cause) {
      this.options.log('could not remove push routes for a revoked device', cause)
    }
  }

  canProxy(): boolean {
    if (this.options.settings.getStopped()) return false
    return this.options.settings.getFeature('opencode') && this.options.harness.configured
  }

  canPush(): boolean {
    if (this.options.settings.getStopped()) return false
    return this.options.settings.getFeature('push') && Boolean(this.options.push)
  }

  canSync(): boolean {
    if (this.options.settings.getStopped()) return false
    return this.options.settings.getSyncEnabled()
  }

  controls(): PanelControls {
    const settings = this.options.settings.get()
    const stopped = settings.stopped
    const features: PanelFeatureControl[] = FEATURE_NAMES.map((name) => {
      const desired = settings.features[name]
      const control: PanelFeatureControl = {
        name,
        configured: this.isConfigured(name),
        desired,
        effective: this.isEffective(name, stopped),
      }
      const error = this.errors.get(name)
      if (error) control.error = error
      return control
    })
    const historyPolicy = this.options.settings.getHistoryPolicy()
    const maintenance = this.historyService?.maintenanceStatus()
    return {
      stopped,
      features,
      monitoring: { enabled: settings.monitoring },
      sync: { ...settings.sync },
      history: {
        enabled: settings.history,
        archiveSealDays: historyPolicy.archiveSealDays,
        retentionDays: historyPolicy.retentionDays,
        ...(maintenance
          ? {
              maintenance: {
                status: maintenance.status,
                lastRunAt: maintenance.lastRunAt,
                ...(maintenance.lastFinishedAt !== undefined
                  ? { lastFinishedAt: maintenance.lastFinishedAt }
                  : {}),
                ...(maintenance.lastError ? { lastError: maintenance.lastError } : {}),
              },
            }
          : {}),
      },
      orchestration: this.orchestration,
    }
  }

  async start(): Promise<void> {
    const settings = this.options.settings.get()
    await this.refreshOrchestration()
    this.orchestrationTimer = setInterval(() => {
      void this.refreshOrchestration().catch((cause) => {
        this.options.log('could not read the orchestration status', cause)
      })
    }, 15_000)
    this.orchestrationTimer.unref?.()
    this.usageReminders?.reconcile()
    this.jobScheduler?.start()
    this.snoozeExpiry.start()
    this.threadDeletions?.start()
    if (settings.orchestration) void this.startOrchestrationAtBoot()

    if (settings.stopped) {
      this.options.log(
        'connections stopped by an admin setting; only the panel and database are running'
      )
      return
    }
    await this.applyDesired()
    // Start after the local listener has a port: a forward points at the live
    // hub port, including the ephemeral fallback.
    await this.sshLinks?.start()
  }

  /**
   * The supervisor queues control requests until its own startup loop finishes,
   * and that loop waits for the hub to become healthy. Keep the boot-time
   * orchestration request off the hub-ready path so the two cannot deadlock.
   */
  private async startOrchestrationAtBoot(): Promise<void> {
    try {
      await startOrchestration(this.serviceControl())
    } catch (cause) {
      this.orchestrationError = errorMessage(cause)
      this.options.log('could not start orchestration', cause)
    }
    try {
      await this.refreshOrchestration()
    } catch (cause) {
      this.options.log('could not read the orchestration status', cause)
    }
  }

  async setFeature(feature: FeatureName, enabled: boolean): Promise<PanelControls> {
    if (this.options.settings.getStopped()) {
      throw new AgentStoppedError()
    }

    this.options.settings.setFeature(feature, enabled)
    this.errors.delete(feature)
    try {
      await this.applyFeature(feature, enabled)
    } catch (cause) {
      const message = errorMessage(cause)
      this.errors.set(feature, message)
      this.options.log(`could not ${enabled ? 'enable' : 'disable'} ${feature}`, cause)
    }
    return this.controls()
  }

  /** Retry the subscriptions file after the operator fixed its permissions. */
  reloadPushStorage(): PanelPushStorage {
    return this.updatePushStorage((push) => push.reloadStorage(), 'reload')
  }

  /** Drop the stored subscriptions so a corrupt or unreadable file is replaced. */
  resetPushStorage(): PanelPushStorage {
    return this.updatePushStorage((push) => push.resetStorage(), 'reset')
  }

  private updatePushStorage(
    update: (push: PushService) => PanelPushStorage,
    action: 'reload' | 'reset'
  ): PanelPushStorage {
    const push = this.options.push
    if (!push) {
      throw new PanelControlError(
        409,
        'push_unavailable',
        this.options.pushError ?? 'Push notifications are not available on this hub.'
      )
    }
    try {
      const storage = update(push)
      if (storage.available) {
        this.options.log(`push subscription storage ${action} (${storage.subscriptions} device(s))`)
      } else {
        this.options.log(`push subscription storage ${action} failed`, storage.error)
      }
      return storage
    } catch (cause) {
      throw new PanelControlError(500, 'push_storage_failed', errorMessage(cause))
    }
  }

  /**
   * Monitoring is a panel concern, not a transport: it stays switchable while
   * connections are off. Turning it off discards the window so no stale
   * numbers survive the decision.
   */
  async setMonitoring(enabled: boolean): Promise<PanelControls> {
    this.options.settings.setMonitoring(enabled)
    this.trafficMeter.setEnabled(enabled)
    this.options.log(enabled ? 'traffic monitoring enabled' : 'traffic monitoring disabled')
    return this.controls()
  }

  /**
   * Orchestration is the master switch for the local service and its
   * client-facing feature. It is independent of the transport stop flag.
   */
  async setOrchestration(enabled: boolean): Promise<PanelControls> {
    const previous = this.options.settings.getOrchestration()
    this.orchestrationError = undefined
    try {
      if (enabled) {
        this.options.settings.setOrchestration(true)
        await startOrchestration(this.serviceControl())
      } else {
        await stopOrchestration(this.serviceControl())
        this.options.settings.setOrchestration(false)
      }
    } catch (cause) {
      this.orchestrationError = errorMessage(cause)
      this.options.log(`could not ${enabled ? 'start' : 'stop'} orchestration`, cause)
      await this.refreshOrchestration()
      throw cause
    }

    await this.refreshOrchestration()
    const next = this.options.settings.getOrchestration()
    if (previous !== next) {
      this.options.log(next ? 'orchestration enabled' : 'orchestration disabled')
    }
    return this.controls()
  }

  async setHistory(update: boolean | PanelHistoryUpdate): Promise<PanelControls> {
    const patch: PanelHistoryUpdate = typeof update === 'boolean' ? { enabled: update } : update
    const previousEnabled = this.options.settings.getHistoryEnabled()
    const previousPolicy = this.options.settings.getHistoryPolicy()
    if (patch.enabled !== undefined) {
      this.options.settings.setHistoryEnabled(patch.enabled)
    }
    if (patch.archiveSealDays !== undefined || patch.retentionDays !== undefined) {
      this.options.settings.setHistoryPolicy({
        ...(patch.archiveSealDays !== undefined ? { archiveSealDays: patch.archiveSealDays } : {}),
        ...(patch.retentionDays !== undefined ? { retentionDays: patch.retentionDays } : {}),
      })
    }
    if (patch.enabled !== undefined) this.refreshHistory()
    const nextPolicy = this.options.settings.getHistoryPolicy()
    if (
      nextPolicy.archiveSealDays !== previousPolicy.archiveSealDays ||
      nextPolicy.retentionDays !== previousPolicy.retentionDays
    ) {
      this.options.log(
        `retained history policy updated (seal ${nextPolicy.archiveSealDays}d, retain ${nextPolicy.retentionDays}d)`
      )
      this.historyService?.refreshMaintenance()
    }
    const enabled = this.options.settings.getHistoryEnabled()
    if (previousEnabled !== enabled) {
      this.options.log(
        enabled ? 'retained thread history enabled' : 'retained thread history disabled'
      )
    }
    return this.controls()
  }

  /** Clear saved transcripts without deleting the live Clara threads. */
  async clearHistory(threadID?: string): Promise<PanelHistoryClearResponse> {
    if (!this.historyService) {
      throw new PanelControlError(
        503,
        'history_unavailable',
        'Retained thread history is unavailable on this hub.'
      )
    }
    const cleared = threadID
      ? (await this.historyService.clearThread(threadID))
        ? 1
        : 0
      : await this.historyService.clearAll()
    this.options.log(
      threadID
        ? `cleared retained history for thread ${threadID}`
        : `cleared retained history (${cleared} thread(s))`
    )
    return { controls: this.controls(), cleared }
  }

  async setSync(update: PanelSyncUpdate): Promise<PanelControls> {
    const previous = this.options.settings.getSync()
    this.options.settings.setSync(update)
    this.options.info.syncEnabled = update.enabled
    this.options.info.syncIntervalMs = update.intervalMs
    this.localAgent.broadcastAgentInfo()
    this.relayAgent?.broadcastAgentInfo()

    if (previous.enabled !== update.enabled) {
      this.options.log(
        update.enabled ? 'client settings sync enabled' : 'client settings sync disabled'
      )
    }
    if (previous.intervalMs !== update.intervalMs) {
      this.options.log(`client settings sync check interval set to ${update.intervalMs}ms`)
    }
    return this.controls()
  }

  /**
   * Update the file-backed panel values. The Web URL lives in server.json and
   * the VAPID contact lives in vapid.json, so this is the one config mutation
   * that is not stored in SQLite.
   */
  async updateConfig(update: PanelConfigUpdate): Promise<PanelConfigInfo> {
    const { config } = this.options
    const pairingProvided = Object.prototype.hasOwnProperty.call(update, 'pairingBaseUrl')
    const vapidProvided = Object.prototype.hasOwnProperty.call(update, 'vapidSubject')
    const localAccessProvided = Object.prototype.hasOwnProperty.call(update, 'localAccess')
    const localBindProvided = Object.prototype.hasOwnProperty.call(update, 'localBindHost')

    let nextAccess = config.localAccess ?? 'loopback'
    let nextCustomHost = config.localCustomHost ?? config.local.bindHost
    if (localAccessProvided) {
      if (config.sources.localAccess === 'env') {
        throw new PanelControlError(
          409,
          'env_override',
          'CLARA_LOCAL_ACCESS is set. Remove it and restart the hub service to edit direct access here.'
        )
      }
      if (!isLocalAccessMode(update.localAccess)) {
        throw new PanelControlError(
          400,
          'invalid_local_access',
          'Choose loopback, docker, lan, or custom direct access.'
        )
      }
      nextAccess = update.localAccess
    }
    if (localBindProvided) {
      if (config.sources.localBindHost === 'env') {
        throw new PanelControlError(
          409,
          'env_override',
          'CLARA_LOCAL_BIND_HOST is set. Remove it and restart the hub service to edit the bind address here.'
        )
      }
      nextCustomHost = normalizeBindHost(update.localBindHost)
    }
    if (nextAccess === 'custom' && !nextCustomHost.trim()) {
      throw new PanelControlError(
        400,
        'local_bind_required',
        'Enter the address the hub should bind for custom direct access.'
      )
    }

    let pairingBaseUrl: string | undefined
    if (pairingProvided) {
      if (config.sources.pairingBaseUrl === 'env') {
        throw new PanelControlError(
          409,
          'env_override',
          'CLARA_PAIRING_BASE_URL is set. Remove it and restart the hub service to edit the Web URL here.'
        )
      }
      const value = update.pairingBaseUrl
      if (value !== null && value !== undefined && value.trim()) {
        try {
          pairingBaseUrl = normalizePairingBaseUrl(value)
        } catch (cause) {
          throw new PanelControlError(400, 'invalid_pairing_base_url', errorMessage(cause))
        }
      }
    }

    let vapidSubject: string | undefined
    const currentVapidSubject = readVapidSubject(config.configDir)
    if (vapidProvided) {
      if (currentVapidSubject.source === 'env') {
        throw new PanelControlError(
          409,
          'env_override',
          'CLARA_VAPID_SUBJECT is set. Remove it and restart the hub service to edit the VAPID contact here.'
        )
      }
      const value = update.vapidSubject
      if (value !== null && value !== undefined && value.trim()) {
        try {
          validateVapidSubject(value)
          vapidSubject = normalizeVapidSubject(value)
        } catch (cause) {
          throw new PanelControlError(400, 'invalid_vapid_subject', errorMessage(cause))
        }
      }
    }

    // Adopting the first custom HTTPS Web URL also adopts it as the VAPID
    // contact while the contact is still the local default. An explicit panel
    // value or CLARA_VAPID_SUBJECT is never overwritten.
    const followWebUrl =
      pairingProvided &&
      !vapidProvided &&
      pairingBaseUrl !== undefined &&
      currentVapidSubject.source !== 'env' &&
      currentVapidSubject.value === DEFAULT_VAPID_SUBJECT &&
      isValidVapidSubject(pairingBaseUrl)
    const nextVapidSubject = followWebUrl ? pairingBaseUrl : vapidSubject
    const writeVapidSubject = vapidProvided || followWebUrl

    if (pairingProvided) {
      savePairingBaseUrl(config.configPath, pairingBaseUrl)
      config.pairingBaseUrl = pairingBaseUrl ?? defaultPairingBaseUrl()
      config.sources.pairingBaseUrl = pairingBaseUrl ? 'file' : 'default'
    }
    if (writeVapidSubject) {
      saveVapidSubject(config.configDir, nextVapidSubject)
      this.options.push?.setSubject(nextVapidSubject ?? DEFAULT_VAPID_SUBJECT)
    }

    if (localAccessProvided || localBindProvided) {
      const previous = {
        access: config.localAccess,
        bindHost: config.local.bindHost,
        bindHosts: config.localBindHosts,
        customHost: config.localCustomHost,
        sourceAccess: config.sources.localAccess,
        sourceBind: config.sources.localBindHost,
      }
      try {
        config.localAccess = nextAccess
        if (nextCustomHost.trim()) config.localCustomHost = nextCustomHost.trim()
        config.localBindHosts = computeLocalBindHosts(nextAccess, config.localCustomHost)
        config.local.bindHost = primaryBindHost(nextAccess, config.localCustomHost)
        config.sources.localAccess = 'file'
        if (localBindProvided) config.sources.localBindHost = 'file'
        await this.restartLocalTransport()
        saveLocalAccess(config.configPath, nextAccess, config.localCustomHost)
      } catch (cause) {
        config.localAccess = previous.access
        config.local.bindHost = previous.bindHost
        config.localBindHosts = previous.bindHosts
        if (previous.customHost) config.localCustomHost = previous.customHost
        else delete config.localCustomHost
        config.sources.localAccess = previous.sourceAccess
        config.sources.localBindHost = previous.sourceBind
        await this.restartLocalTransport().catch(() => undefined)
        throw new PanelControlError(400, 'local_bind_failed', errorMessage(cause))
      }
    }

    return panelConfigInfo(config)
  }

  async updateRelay(update: PanelRelayUpdate): Promise<PanelRelayMutationResponse> {
    const { config } = this.options
    const sources = config.sources
    const envUrl = sources.relayUrl === 'env' ? config.relay?.url : undefined
    const envRoom = sources.relayRoom === 'env' ? config.relay?.room : undefined
    const envAgentToken = sources.agentToken === 'env' ? config.relay?.agentToken : undefined

    if (envUrl && update.url !== undefined) {
      throw new PanelControlError(
        409,
        'env_override',
        'CLARA_RELAY_URL is set. Remove it and restart the hub service to edit the relay URL here.'
      )
    }
    if (envAgentToken && update.agentToken !== undefined) {
      throw new PanelControlError(
        409,
        'env_override',
        'CLARA_AGENT_TOKEN is set. Remove it and restart the hub service to edit the hub token here.'
      )
    }
    let url = envUrl
    if (!envUrl) {
      if (update.url === undefined) {
        throw new PanelControlError(400, 'relay_url_required', 'Enter a relay URL')
      }
      try {
        url = normalizeRelayUrl(update.url)
      } catch (cause) {
        throw new PanelControlError(400, 'invalid_relay_url', errorMessage(cause))
      }
    }
    if (!url) throw new PanelControlError(400, 'relay_url_required', 'Enter a relay URL')

    const agentToken =
      envAgentToken ?? tokenValue(update.agentToken, config.relay?.agentToken, 'hub token')
    if (!agentToken) {
      throw new PanelControlError(
        400,
        'relay_tokens_required',
        'Enter the relay hub token, or remove the relay URL. The hub cannot connect without it.'
      )
    }

    const room = envRoom ?? config.relay?.room ?? createRelayRoom()
    const roomSource = envRoom ? 'env' : config.relay?.room ? sources.relayRoom : 'generated'
    const stored = readRelayTarget(config.configPath)
    saveRelayTarget(config.configPath, {
      ...(envUrl ? (stored?.url ? { url: stored.url } : {}) : { url }),
      ...(envRoom ? (stored?.room ? { room: stored.room } : {}) : { room }),
    })
    await this.writeRelayCredentials({
      ...(envAgentToken ? {} : { agentToken }),
    })

    config.relay = { url, room, agentToken }
    config.sources.relayUrl = envUrl ? 'env' : 'file'
    config.sources.relayRoom = roomSource
    config.sources.agentToken = envAgentToken ? 'env' : 'file'
    this.applyRelayConfig(config.relay)
    this.options.onRelayTargetChanged?.()
    this.options.log('relay target saved from the panel')
    return { config: panelConfigInfo(config) }
  }

  async clearRelay(): Promise<PanelRelayMutationResponse> {
    const { config } = this.options
    const sources = config.sources
    const envUrl = sources.relayUrl === 'env' ? config.relay?.url : undefined
    const envRoom = sources.relayRoom === 'env' ? config.relay?.room : undefined
    const envAgentToken = sources.agentToken === 'env' ? config.relay?.agentToken : undefined
    if (envUrl && !envAgentToken) {
      throw new PanelControlError(
        409,
        'env_relay_incomplete',
        'The relay URL comes from CLARA_RELAY_URL. Set CLARA_AGENT_TOKEN, or remove the relay URL, before clearing the panel relay.'
      )
    }

    const stored = readRelayTarget(config.configPath)
    forgetRelayCredentials(config.configDir)
    if (!envUrl) {
      saveRelayTarget(config.configPath, undefined)
      config.relay = undefined
      config.sources.relayUrl = 'none'
      config.sources.relayRoom = 'none'
      config.sources.agentToken = 'none'
      this.applyRelayConfig(undefined)
      this.options.onRelayTargetChanged?.()
      this.options.log('relay target cleared from the panel')
      return { config: panelConfigInfo(config) }
    }

    const room = envRoom ?? config.relay?.room
    if (!room) throw new PanelControlError(409, 'relay_room_missing', 'The relay room is missing')
    if (!envAgentToken) {
      throw new PanelControlError(
        409,
        'env_relay_incomplete',
        'Set CLARA_AGENT_TOKEN in the environment before clearing the panel relay.'
      )
    }
    saveRelayTarget(config.configPath, {
      ...(envRoom ? (stored?.room ? { room: stored.room } : {}) : { room }),
    })
    config.relay = {
      url: envUrl,
      room,
      agentToken: envAgentToken,
    }
    config.sources.relayRoom = envRoom ? 'env' : stored?.room ? 'file' : 'generated'
    this.applyRelayConfig(config.relay)
    this.options.onRelayTargetChanged?.()
    this.options.log('panel relay values cleared; the environment relay remains')
    return { config: panelConfigInfo(config) }
  }

  async regenerateRelayRoom(): Promise<PanelRelayMutationResponse> {
    const { config } = this.options
    if (config.sources.relayRoom === 'env') {
      throw new PanelControlError(
        409,
        'env_override',
        'CLARA_RELAY_ROOM is set. Remove it and restart the hub service to regenerate the room here.'
      )
    }
    if (!config.relay) {
      throw new PanelControlError(409, 'relay_not_configured', 'Configure a relay first')
    }

    const room = createRelayRoom()
    saveRelayRoom(config.configPath, room)
    config.relay.room = room
    config.sources.relayRoom = 'generated'
    this.applyRelayConfig(config.relay)
    this.options.log('relay room regenerated from the panel')
    return { config: panelConfigInfo(config) }
  }

  private async writeRelayCredentials(credentials: RelayCredentials): Promise<void> {
    const secretKey = this.options.secretKey
    if (!secretKey) {
      throw new PanelControlError(
        503,
        'relay_store_unavailable',
        'The hub secret key is unavailable, so the relay token cannot be saved'
      )
    }
    await saveRelayCredentials(this.options.config.configDir, secretKey, credentials)
  }

  async createDevicePairing(value: unknown): Promise<PanelDevicePairingMutationResponse> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new PanelControlError(400, 'invalid_body', 'Use a JSON object')
    }
    const record = value as Record<string, unknown>
    if ('localOnly' in record && typeof record.localOnly !== 'boolean') {
      throw new PanelControlError(400, 'invalid_local_only', 'localOnly must be a boolean')
    }
    const localOnly = record.localOnly === true
    const { config } = this.options
    const relayIncomplete = Boolean(config.relay && !relayUsable(config.relay))
    const useLocal = localOnly || relayIncomplete
    if (!localOnly && relayIncomplete) {
      this.options.log('the relay hub token is missing; created a local browser pairing')
    }
    this.options.devices.pruneExpiredTokens()
    const payload = await createPairingPayload(config, this.options.devices, {
      noRelay: useLocal,
    })
    const link = buildPairingUrl(
      pairingLinkBase(config.pairingBaseUrl, config.local.host, { noRelay: useLocal }),
      payload
    )
    const code = `${PAIRING_CODE_PREFIX}${encodePairingCode(payload)}`
    return {
      pairing: {
        id: payload.enrollId,
        code,
        link,
        wsUrl: payload.wsUrl,
        room: payload.room,
        transport: payload.room === 'local' ? 'local' : 'relay',
        fingerprint: payload.fingerprint,
        expiresAt: new Date(payload.expiresAt).toISOString(),
      },
    }
  }

  cancelDevicePairing(id: string): void {
    this.options.devices.cancelPairingToken(id)
  }

  async createHarnessPairing(value: unknown): Promise<PanelHarnessPairingMutationResponse> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new PanelControlError(400, 'invalid_body', 'Use a JSON object')
    }
    const record = value as Record<string, unknown>
    const kind = typeof record.kind === 'string' ? record.kind.trim() : ''
    const label = typeof record.label === 'string' ? record.label.trim() : ''
    if (!kind) throw new PanelControlError(400, 'invalid_kind', 'Choose a harness type')
    const installMethod = isAdapterInstallMethod(record.method) ? record.method : undefined
    const requestedTransport =
      record.transport === 'local' ||
      record.transport === 'relay' ||
      record.transport === 'docker' ||
      record.transport === 'forward'
        ? record.transport
        : 'local'
    const requestedWsUrl = typeof record.wsUrl === 'string' ? record.wsUrl.trim() : ''
    if (requestedTransport === 'relay' && requestedWsUrl) {
      throw new PanelControlError(
        400,
        'relay_url_fixed',
        'A relay pairing always uses the configured relay URL.'
      )
    }
    if (requestedTransport === 'forward' && !requestedWsUrl) {
      throw new PanelControlError(
        400,
        'ws_url_required',
        'A forward pairing needs the SSH reverse-forward target.'
      )
    }
    if (requestedWsUrl && !/^ws:\/\//i.test(requestedWsUrl)) {
      throw new PanelControlError(
        400,
        'invalid_ws_url',
        'A direct pairing URL must start with ws://. Configure the relay for a wss:// pairing.'
      )
    }
    const relay = relayUsable(this.options.config.relay) ? this.options.config.relay : undefined
    if (requestedTransport === 'relay' && !relay) {
      throw new PanelControlError(
        400,
        'relay_tokens_required',
        'Save the relay hub token in the Relay card before creating a relay pairing.'
      )
    }
    const transport = requestedTransport
    const pairingTransport =
      transport === 'relay' ? 'relay' : transport === 'forward' ? 'forward' : 'local'
    const pairing = await harnessCall(() =>
      this.options.harness.createPairing({
        kind,
        label: label || kind,
        ...(installMethod ? { installMethod } : {}),
        transport: pairingTransport,
      })
    )
    const localPort = this.options.config.local.port
    const room = transport === 'relay' && relay ? relay.room : 'local'
    let wsUrl: string
    if (transport === 'relay' && relay) {
      wsUrl = relayWsUrl(relay.url, room)
    } else if (transport === 'forward') {
      wsUrl = requestedWsUrl
    } else if (transport === 'docker') {
      wsUrl =
        requestedWsUrl ||
        (isContainerized() ? `ws://server:${localPort}/ws` : (this.localContainerUrl ?? ''))
      if (!wsUrl) {
        throw new PanelControlError(
          400,
          'ws_url_required',
          'The hub has no container-reachable address. Enter the WebSocket URL the container can reach, allow Docker access, or configure the relay.'
        )
      }
    } else {
      wsUrl = requestedWsUrl || `ws://${this.options.config.local.host}:${localPort}/ws`
    }
    const grant =
      transport === 'relay' && relay
        ? await createRelayGrant({
            room: relay.room,
            id: pairing.id,
            agentToken: relay.agentToken,
            ttlSeconds: ENROLLMENT_GRANT_TTL_SECONDS,
            kind: 'adapter',
          })
        : undefined
    const payload: HarnessPairingPayload = {
      v: PROTOCOL_VERSION,
      role: 'adapter' as const,
      kind,
      wsUrl,
      room,
      enrollId: pairing.id,
      enrollToken: pairing.token,
      ...(grant ? { grant: grant.grant } : {}),
      fingerprint: pairing.fingerprint,
      expiresAt: pairing.expiresAt,
    }
    const code = `${HARNESS_PAIRING_CODE_PREFIX}${encodeHarnessPairingCode(payload)}`
    return {
      pairing: {
        id: pairing.id,
        kind,
        label: label || kind,
        transport,
        ...(pairing.installMethod ? { installMethod: pairing.installMethod } : {}),
        code,
        wsUrl,
        room,
        fingerprint: pairing.fingerprint,
        expiresAt: new Date(pairing.expiresAt).toISOString(),
        createdAt: new Date(pairing.createdAt).toISOString(),
      },
    }
  }

  /**
   * Issue the pairing and the install command for one adapter kind. The caller
   * runs the command on the machine that owns the harness; the hub only issues.
   * The transport can be overridden when the installer will run somewhere that
   * cannot reach the hub's configured local address.
   */
  async createAdapterPairing(input: AdapterInstallOfferInput): Promise<AdapterInstallOffer> {
    const install = this.options.install
    if (!install) {
      throw new PanelControlError(503, 'install_unavailable', 'Adapter setup is not available.')
    }
    const kind = validateKind(input.kind)
    const opencodeUrl = validateOpencodeUrl(input.opencodeUrl)
    const harnessPath = validateHarnessPath(input.harnessPath)
    const transport = input.transport ?? this.transportForMethod(input.method)
    if (transport === 'forward') {
      return this.createSshForwardAdapterPairing(input, kind, opencodeUrl, harnessPath)
    }
    if (input.method === 'ssh' && transport !== 'relay' && !input.wsUrl) {
      throw new PanelControlError(
        400,
        'ws_url_required',
        'Enter the WebSocket URL the remote machine can reach, or configure the relay.'
      )
    }
    const resolved = await install.manifest(kind, input.registryId)
    const pairing = await this.createHarnessPairing({
      kind,
      label: installLabel(kind),
      transport,
      ...(input.method ? { method: input.method } : {}),
      ...(input.wsUrl ? { wsUrl: input.wsUrl } : {}),
    })
    const command = install.command(
      resolved.manifest,
      pairing.pairing.code,
      opencodeUrl,
      resolved.sourceUrl,
      harnessPath
    )
    return {
      pairing: pairing.pairing,
      manifest: resolved.manifest,
      command,
      deepLink: install.deepLink(pairing.pairing.code, kind),
      registryId: resolved.registryId,
      provider: resolved.provider,
      sourceUrl: resolved.sourceUrl,
    }
  }

  /**
   * Issue an adapter pairing through a hub-owned SSH reverse forward. The link
   * for the SSH target is created on first use and reused by later forward
   * pairings for the same host. The pair's fingerprint attaches after pairing.
   */
  private async createSshForwardAdapterPairing(
    input: AdapterInstallOfferInput,
    kind: string,
    opencodeUrl: string | undefined,
    harnessPath: string | undefined
  ): Promise<AdapterInstallOffer> {
    const install = this.options.install
    if (!install) {
      throw new PanelControlError(503, 'install_unavailable', 'Adapter setup is not available.')
    }
    const forward = input.forward
    if (!forward || typeof forward !== 'object' || Array.isArray(forward)) {
      throw new PanelControlError(
        400,
        'forward_target_required',
        'Enter an SSH host for this forward pairing.'
      )
    }
    const sshLinks = this.sshLinks
    if (!sshLinks) {
      throw new PanelControlError(
        503,
        'ssh_links_unavailable',
        'SSH host links are unavailable on this hub.'
      )
    }
    const remotePort = forward.remotePort ?? 8788
    const resolved = sshLinks.ensureForTarget({
      ...(forward.alias !== undefined ? { alias: forward.alias } : {}),
      ...(forward.hostname !== undefined ? { hostname: forward.hostname } : {}),
      ...(forward.user !== undefined ? { user: forward.user } : {}),
      ...(forward.port !== undefined ? { port: forward.port } : {}),
      remotePort,
    })
    const opened = await sshLinks.ensureOpen(resolved.link.id)
    if (!opened.link.reachable) {
      const target = opened.link.alias ?? opened.link.hostname ?? opened.link.name
      const detail = opened.link.error ?? 'The SSH forward is not reachable.'
      throw new PanelControlError(
        409,
        'ssh_forward_unavailable',
        `The SSH forward to ${target} on remote port ${opened.link.remotePort} is not ready: ${detail}`
      )
    }
    const expectedWsUrl = `ws://127.0.0.1:${opened.link.remotePort}/ws`
    const requestedWsUrl = input.wsUrl?.trim()
    if (requestedWsUrl && requestedWsUrl !== expectedWsUrl) {
      throw new PanelControlError(
        400,
        'ws_url_fixed',
        `An SSH-forward adapter always uses ${expectedWsUrl}.`
      )
    }
    const resolvedManifest = await install.manifest(kind, input.registryId)
    const pairing = await this.createHarnessPairing({
      kind,
      label: installLabel(kind),
      transport: 'forward',
      ...(input.method ? { method: input.method } : {}),
      wsUrl: expectedWsUrl,
    })
    await sshLinks.attachFingerprint(opened.link.id, pairing.pairing.fingerprint)
    const command = install.command(
      resolvedManifest.manifest,
      pairing.pairing.code,
      opencodeUrl,
      resolvedManifest.sourceUrl,
      harnessPath
    )
    return {
      pairing: pairing.pairing,
      manifest: resolvedManifest.manifest,
      command,
      deepLink: install.deepLink(pairing.pairing.code, kind),
      registryId: resolvedManifest.registryId,
      provider: resolvedManifest.provider,
      sourceUrl: resolvedManifest.sourceUrl,
    }
  }

  async adapterManifest(kind: string, registryId?: string): Promise<AdapterManifestResult> {
    const install = this.options.install
    if (!install) {
      throw new PanelControlError(503, 'install_unavailable', 'Adapter setup is not available.')
    }
    const resolved = await install.manifest(validateKind(kind), registryId)
    return {
      manifest: resolved.manifest,
      registryId: resolved.registryId,
      provider: resolved.provider,
      sourceUrl: resolved.sourceUrl,
      manifestUrl: resolved.manifestUrl,
    }
  }

  private transportForMethod(method: AdapterInstallMethod | undefined): PanelHarnessSetupMode {
    const relay = relayUsable(this.options.config.relay) ? this.options.config.relay : undefined
    if (method === 'ssh') return relay ? 'relay' : 'local'
    if (method === 'docker') return 'docker'
    if (method === 'local') return 'local'
    if (relay) return 'relay'
    return 'local'
  }

  async cancelHarnessPairing(id: string): Promise<void> {
    this.options.harness.cancelPairing(id)
  }

  async testHarness(id: string): Promise<PanelHarnessTestResult> {
    const result = await harnessCall(() => this.options.harness.probeConnection(id))
    this.options.harness.recordTest(id, result.ok, result.ok ? undefined : result.message)
    return toPanelHarnessTest(result)
  }

  async updateHarness(id: string): Promise<PanelHarnessUpdateResult> {
    const connection = this.options.harness.list().find((item) => item.id === id)
    if (!connection) {
      throw new PanelControlError(
        404,
        'harness_not_found',
        'That harness connection no longer exists.'
      )
    }
    if (!connection.online) {
      throw new PanelControlError(409, 'harness_offline', 'Connect the adapter before updating it.')
    }
    const install = this.options.install
    if (!install) {
      throw new PanelControlError(503, 'install_unavailable', 'Adapter setup is not available.')
    }
    const resolved = await install.latestManifest(connection.kind)
    const to = resolved.manifest.version
    const from = connection.adapterVersion
    if (!from) {
      throw new PanelControlError(
        409,
        'update_unavailable',
        'The adapter has not reported a release version.'
      )
    }

    let info: HarnessInfo | undefined
    try {
      const response = await this.options.harness.requestFor(
        connection.harnessId,
        { method: 'GET', path: '/info' },
        AbortSignal.timeout(5_000)
      )
      if (!response.ok) {
        throw new PanelControlError(
          409,
          'update_unsupported',
          `The adapter answered its update check with ${response.status}.`
        )
      }
      const body = (await response.json()) as unknown
      if (!isHarnessInfo(body)) {
        throw new PanelControlError(409, 'update_unsupported', 'The adapter returned invalid info.')
      }
      info = body
    } catch (cause) {
      if (cause instanceof HarnessOfflineError) {
        throw new PanelControlError(409, 'harness_offline', 'The adapter went offline.')
      }
      if (cause instanceof Error && cause.name === 'TimeoutError') {
        throw new PanelControlError(504, 'update_timeout', 'The adapter did not answer in time.')
      }
      throw cause
    }
    if (!info) {
      throw new PanelControlError(409, 'update_unsupported', 'The adapter did not report its info.')
    }
    if (
      !isAdapterUpdateAvailable({
        current: from,
        latest: to,
        currentAt: info.adapter.installedAt ?? connection.adapterInstalledAt,
        latestAt: resolved.manifest.publishedAt,
      })
    ) {
      throw new PanelControlError(409, 'already_current', `The adapter already runs ${from}.`)
    }
    const maintenance = info.capabilities.maintenance as { update?: unknown } | undefined
    if (maintenance?.update !== true) {
      throw new PanelControlError(
        409,
        'update_unsupported',
        'This adapter version cannot update itself. Reinstall it with the current command.'
      )
    }

    let response: Response
    try {
      response = await this.options.harness.requestFor(
        connection.harnessId,
        {
          method: 'POST',
          path: '/maintenance/update',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            version: to,
            source: {
              registryId: resolved.registryId,
              registryUrl: resolved.sourceUrl,
              provider: resolved.provider,
              section: 'adapters',
            },
          }),
        },
        AbortSignal.timeout(5 * 60_000)
      )
    } catch (cause) {
      if (cause instanceof HarnessOfflineError) {
        throw new PanelControlError(409, 'harness_offline', 'The adapter went offline.')
      }
      if (cause instanceof Error && cause.name === 'TimeoutError') {
        throw new PanelControlError(
          504,
          'update_timeout',
          'The adapter did not finish the update request in time.'
        )
      }
      throw cause
    }
    if (!response.ok) {
      const failure = await readHarnessFailure(response)
      throw new PanelControlError(
        response.status,
        failure?.code ?? 'update_failed',
        failure?.message ?? `The adapter refused the update (${response.status}).`
      )
    }
    const body = (await response.json()) as { from?: unknown; to?: unknown }
    return {
      from: typeof body.from === 'string' ? body.from : from,
      to: typeof body.to === 'string' ? body.to : to,
    }
  }

  async setHarnessOfflineAlerts(
    id: string,
    enabled: boolean
  ): Promise<PanelHarnessMutationResponse> {
    await harnessCall(async () => this.options.harness.setNotifyWhenOffline(id, enabled))
    return harnessMutation(this.options.harness, this.controls())
  }

  async deleteHarness(id: string): Promise<PanelHarnessMutationResponse> {
    const adapterId = this.options.harness.adapterIdFor(id)
    await harnessCall(async () => this.options.harness.remove(id))
    if (adapterId) this.access.revoke('adapter', adapterId)
    return harnessMutation(this.options.harness, this.controls())
  }

  async forgetHarness(id: string): Promise<PanelHarnessMutationResponse> {
    const adapterId = this.options.harness.adapterIdFor(id)
    await harnessCall(async () => this.options.harness.forget(id))
    if (adapterId) this.access.revoke('adapter', adapterId)
    return harnessMutation(this.options.harness, this.controls())
  }

  async setStopped(stopped: boolean): Promise<PanelControls> {
    if (this.options.settings.getStopped() === stopped) return this.controls()
    this.options.settings.setStopped(stopped)

    if (stopped) {
      this.errors.clear()
      this.options.log('connections stopped by an admin setting')
      await this.sshLinks?.pause()
      await this.stopLocal()
      this.relayClient?.close()
      this.stopPushMonitor()
      await this.historyService?.stop()
      this.stopEventHub()
      this.localAgent.reset()
      this.relayAgent?.reset()
      return this.controls()
    }

    this.options.log('connections started by an admin setting')
    await this.applyDesired()
    await this.sshLinks?.start()
    return this.controls()
  }

  async close(): Promise<void> {
    if (this.orchestrationTimer) clearInterval(this.orchestrationTimer)
    this.orchestrationTimer = undefined
    this.snoozeExpiry.stop()
    this.threadDeletions?.stop()
    this.harnessUnsubscribe?.()
    this.harnessUnsubscribe = undefined
    await this.stopLocal('agent shutting down')
    this.options.voice?.close()
    this.relayClient?.close()
    this.stopPushMonitor()
    this.jobScheduler?.stop()
    await this.historyService?.stop()
    this.stopEventHub()
    await this.sshLinks?.closeAll()
    this.options.harness.close()
    this.localAgent.close()
    this.relayAgent?.close()
  }

  private async refreshOrchestration(): Promise<void> {
    const next = await readOrchestrationControl(
      this.options.settings.getOrchestration(),
      this.orchestrationError
    )
    if (next.effective) this.orchestrationError = undefined
    const changed = next.effective !== this.orchestration.effective
    this.orchestration = next
    this.options.info.orchestration = next.effective
    if (!changed) return
    this.localAgent.broadcastAgentInfo()
    this.relayAgent?.broadcastAgentInfo()
    this.options.log(
      next.effective ? 'orchestration service is reachable' : 'orchestration service is unavailable'
    )
  }

  private async applyDesired(): Promise<void> {
    for (const feature of FEATURE_ORDER) {
      const enabled = this.options.settings.getFeature(feature)
      this.errors.delete(feature)
      try {
        await this.applyFeature(feature, enabled)
      } catch (cause) {
        const message = errorMessage(cause)
        this.errors.set(feature, message)
        this.options.log(`could not ${enabled ? 'enable' : 'disable'} ${feature}`, cause)
      }
    }
    // The harness event stream is a hub concern: push and future
    // consumers share it, so it starts even when push is off.
    this.startEventHub()
    this.refreshHistory()
  }

  /** Start or stop log-backed history capture with the transport. */
  refreshHistory(): void {
    if (!this.historyService) return
    if (this.options.settings.getStopped() || !this.options.harness.configured) {
      void this.historyService.stop()
      return
    }
    this.historyService.start()
    this.historyService.refresh()
  }

  private startEventHub(): void {
    if (this.options.settings.getStopped()) return
    this.harnessEvents.start()
    this.threadSignalProjector.start()
    this.caseService?.start(this.harnessEvents)
    this.threadResume?.start()
    this.runningActivity.start()
  }

  private stopEventHub(): void {
    this.harnessEvents.stop()
    this.threadSignalProjector.stop()
    this.caseService?.stop()
    this.threadResume?.stop()
    this.runningActivity.stop()
  }

  private async applyFeature(feature: FeatureName, enabled: boolean): Promise<void> {
    switch (feature) {
      case 'opencode':
        this.syncPushMonitor()
        this.refreshHistory()
        if (enabled) void this.yolo.sweep()
        return
      case 'local':
        if (enabled) {
          await this.localTransport.start()
          const addresses = this.localAddresses
          if (addresses.length === 0) this.options.log('local WebSocket listening')
          for (const address of addresses) {
            this.options.log(`local WebSocket listening on ${address.url}`)
          }
        } else {
          await this.stopLocal('local transport disabled by an admin setting')
          this.localAgent.reset()
          this.options.onLocalEndpointChange?.()
        }
        return
      case 'relay':
        if (!enabled) {
          this.relayClient?.close()
          return
        }
        if (!this.relayConfigured()) {
          if (this.options.config.relay) this.errors.set('relay', RELAY_TOKENS_MISSING)
          return
        }
        if (!this.relayClient) return
        this.relayClient.start()
        return
      case 'push':
        if (enabled && !this.options.push) {
          throw new Error(this.options.pushError ?? 'Push notifications are not available')
        }
        this.syncPushMonitor()
        return
    }
  }

  private syncPushMonitor(): void {
    const settings = this.options.settings.get()
    const shouldRun =
      !settings.stopped &&
      settings.features.push &&
      settings.features.opencode &&
      this.options.harness.configured &&
      Boolean(this.options.push)
    if (!shouldRun) {
      this.stopPushMonitor()
      return
    }
    if (!this.pushMonitor) return
    this.pushMonitor.start()
    this.pushMonitorRunning = true
  }

  private stopPushMonitor(): void {
    this.pushMonitor?.close()
    this.pushMonitorRunning = false
  }

  private async stopLocal(reason = 'local transport disabled'): Promise<void> {
    try {
      await this.localTransport.stop(reason)
    } catch (cause) {
      this.options.log('could not stop the local transport', cause)
    }
  }

  /** Apply new bind addresses without restarting the hub process. */
  private async restartLocalTransport(): Promise<void> {
    const wasRunning = this.localTransport.active
    if (wasRunning) await this.localTransport.stop('local access changed')
    this.localTransport.setHosts(
      this.options.config.localBindHosts ?? [this.options.config.local.bindHost]
    )
    if (wasRunning) await this.localTransport.start()
    this.options.onLocalEndpointChange?.()
  }

  private isConfigured(feature: FeatureName): boolean {
    switch (feature) {
      case 'relay':
        return this.relayConfigured()
      case 'push':
        return Boolean(this.options.push)
      default:
        return true
    }
  }

  private isEffective(feature: FeatureName, stopped: boolean): boolean {
    if (stopped) return false
    switch (feature) {
      case 'opencode':
        return this.options.settings.getFeature('opencode')
      case 'local':
        return this.options.settings.getFeature('local') && this.localTransport.active
      case 'relay':
        return (
          this.options.settings.getFeature('relay') &&
          this.relayConfigured() &&
          (this.relayClient?.isRunning ?? false)
        )
      case 'push':
        return (
          this.options.settings.getFeature('push') &&
          Boolean(this.options.push) &&
          this.pushMonitorRunning
        )
    }
  }

  private relayConfigured(): boolean {
    return relayUsable(this.options.config.relay)
  }

  private async onHarnessChanged(): Promise<void> {
    // Adapters own their live sessions. Resetting the agents here would drop
    // the enrollment session before the hub can answer it, and would tear down
    // the credential session the moment it registers.
    this.harnessEvents.sync()
    this.refreshHistory()
    this.historyService?.sync()
    this.pushMonitor?.sync()
    this.threadResume?.sync()
    await this.refreshHarnessInfo()
    this.syncPushMonitor()
    const connections = this.options.harness.list()
    this.options.log(
      connections.length > 0
        ? `paired harnesses: ${connections.length} (${connections.filter((item) => item.online).length} online)`
        : 'no harness connection is configured'
    )
  }

  private async refreshHarnessInfo(): Promise<void> {
    this.options.info.opencodeVersion = this.options.harness
      .list()
      .find((connection) => connection.online && connection.harnessVersion)?.harnessVersion
    this.localAgent.broadcastAgentInfo()
    this.relayAgent?.broadcastAgentInfo()
  }

  private logRelayStatus(status: RelayStatus): void {
    if (status === 'offline' || status === 'online' || status === 'connecting') {
      const url = this.options.config.relay?.url
      this.options.log(`relay ${status}${url ? ` (${url})` : ''}`)
    }
  }
}

export class AgentStoppedError extends Error {
  readonly code = 'agent_stopped'
  readonly status = 409

  constructor() {
    super('Connections are off. Go online before changing features.')
    this.name = 'AgentStoppedError'
  }
}

function tokenValue(
  value: string | undefined,
  current: string | undefined,
  label: string
): string | undefined {
  if (value === undefined) return current
  const trimmed = value.trim()
  if (!trimmed) {
    throw new PanelControlError(400, 'invalid_relay_token', `The relay ${label} cannot be empty`)
  }
  // Both tokens travel as `clara.auth.*` subprotocol values, so a comma breaks
  // the header and short values are guessable. The relay rejects the same shape.
  if (trimmed.length < 32 || trimmed.length > 512 || /[\s,]/.test(trimmed)) {
    throw new PanelControlError(
      400,
      'invalid_relay_token',
      'The relay token must be at least 32 characters with no spaces or commas. Use the generated value or `openssl rand -base64 32`.'
    )
  }
  return trimmed
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function primaryBindHost(access: LocalAccessMode, customHost?: string): string {
  if (access === 'lan') return '0.0.0.0'
  if (access === 'custom') return customHost?.trim() || '127.0.0.1'
  return '127.0.0.1'
}

function normalizeBindHost(value: string | null | undefined): string {
  const host = value?.trim() ?? ''
  if (!host) return ''
  if (host.includes('://') || /\s/.test(host)) {
    throw new PanelControlError(
      400,
      'invalid_local_bind',
      'Enter a bind address or hostname without a scheme or spaces.'
    )
  }
  return host
}

async function readHarnessFailure(
  response: Response
): Promise<{ code?: string; message?: string } | undefined> {
  try {
    const value = (await response.json()) as {
      error?: { code?: unknown; message?: unknown }
      message?: unknown
    }
    return {
      ...(typeof value.error?.code === 'string' ? { code: value.error.code } : {}),
      ...(typeof value.error?.message === 'string'
        ? { message: value.error.message }
        : typeof value.message === 'string'
          ? { message: value.message }
          : {}),
    }
  } catch {
    return undefined
  }
}

async function harnessCall<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    if (cause instanceof HarnessValidationError) {
      throw new PanelControlError(400, cause.code, cause.message)
    }
    throw cause
  }
}
