import { z } from 'zod'
import { adapterInstallMethodSchema } from './harness.ts'
import { claraHarnessHostSchema } from './info.ts'
import { claraRoutingScopeSchema } from './routing.ts'
import { claraHostResourceMetricsSchema } from './running.ts'

export const claraHubValueSourceSchema = z
  .enum(['env', 'file', 'database', 'default', 'generated', 'runtime', 'none'])
  .meta({ id: 'ClaraHubValueSource' })

export const claraHubHealthSchema = z
  .enum(['ok', 'warn', 'error', 'missing'])
  .meta({ id: 'ClaraHubHealth' })

export const claraHubDeviceClassSchema = z
  .enum(['desktop', 'mobile'])
  .meta({ id: 'ClaraHubDeviceClass' })

export const claraHubTransportSchema = z.enum(['local', 'relay']).meta({ id: 'ClaraHubTransport' })

/** How a live connection reaches the hub. Forward uses an SSH reverse forward. */
export const claraHubConnectionTransportSchema = z
  .enum(['local', 'relay', 'forward'])
  .meta({ id: 'ClaraHubConnectionTransport' })

export const claraHubClientKindSchema = z
  .enum(['device', 'enroll', 'adapter'])
  .meta({ id: 'ClaraHubClientKind' })

export const claraHubRelayStatusSchema = z
  .enum(['disabled', 'stopped', 'connecting', 'online', 'reconnecting', 'offline'])
  .meta({ id: 'ClaraHubRelayStatus' })

/** Which interfaces the hub's local WebSocket listener binds. */
export const claraHubLocalAccessModeSchema = z
  .enum(['loopback', 'docker', 'lan', 'custom'])
  .meta({ id: 'ClaraHubLocalAccessMode' })

export const claraHubHarnessSetupModeSchema = z
  .enum(['local', 'docker', 'relay', 'forward'])
  .meta({ id: 'ClaraHubHarnessSetupMode' })

export const claraHubFeatureNameSchema = z
  .enum(['opencode', 'local', 'relay', 'push'])
  .meta({ id: 'ClaraHubFeatureName' })

export const claraHubCasesTargetSchema = z
  .enum(['thread', 'fixed'])
  .meta({ id: 'ClaraHubCasesTarget' })

export const claraHubOrchestrationStateSchema = z
  .enum(['local', 'container', 'external', 'stopped', 'unresponsive', 'foreign'])
  .meta({ id: 'ClaraHubOrchestrationState' })

export const claraHubStorageKeySchema = z
  .enum(['config', 'subscriptions', 'vapid', 'database', 'setup-token', 'secret-key'])
  .meta({ id: 'ClaraHubStorageKey' })

export const claraHubTrafficSpikeSchema = z
  .enum(['bytes', 'requests', 'errors'])
  .meta({ id: 'ClaraHubTrafficSpike' })

export const claraHubLogLevelSchema = z
  .enum(['info', 'warn', 'error'])
  .meta({ id: 'ClaraHubLogLevel' })

function hubValueSchema<T extends z.ZodType>(value: T) {
  return z.object({
    value,
    source: claraHubValueSourceSchema,
  })
}

export const claraHubAgentInfoSchema = z
  .object({
    version: z.string(),
    protocol: z.number(),
    startedAt: z.string(),
    uptimeMs: z.number(),
    pid: z.number(),
    node: z.string(),
    platform: z.string(),
    arch: z.string(),
    memoryRssBytes: z.number(),
    configPath: z.string(),
    configDir: z.string(),
    pairedDevices: z.number(),
    stopped: z.boolean(),
    /** True when this hub service runs in a container. */
    container: z.boolean(),
    /** The hub machine's OS hostname; absent on an older hub. */
    hostname: z.string().optional(),
  })
  .meta({ id: 'ClaraHubAgentInfo' })

/** A concrete address an adapter or client can dial to reach the hub. */
export const claraHubLocalAddressSchema = z
  .object({
    /** Loopback, a local Docker bridge, or a local network interface. */
    scope: z.enum(['loopback', 'docker', 'lan']),
    host: z.string(),
    url: z.string(),
  })
  .meta({ id: 'ClaraHubLocalAddress' })

export const claraHubConfigInfoSchema = z
  .object({
    localHost: hubValueSchema(z.string()),
    localAccess: hubValueSchema(claraHubLocalAccessModeSchema).optional(),
    localBindHost: hubValueSchema(z.string()).optional(),
    localPort: hubValueSchema(z.number()),
    relayUrl: hubValueSchema(z.string().nullable()),
    relayRoom: hubValueSchema(z.string().nullable()),
    pairingBaseUrl: hubValueSchema(z.string()),
    vapidSubject: hubValueSchema(z.string()),
  })
  .meta({ id: 'ClaraHubConfigInfo' })

export const claraHubHarnessSchema = z
  .object({
    id: z.string(),
    harnessId: z.string(),
    /**
     * The long-lived adapter credential id. Case settings store this value when a
     * fixed summarizer target names the adapter; an older hub may omit it.
     */
    adapterId: z.string().optional(),
    kind: z.string(),
    label: z.string(),
    transport: claraHubConnectionTransportSchema,
    online: z.boolean(),
    /** The machine or container the adapter reports, with the install method. */
    host: claraHarnessHostSchema.optional(),
    /** Fingerprint of the paired adapter credential. */
    fingerprint: z.string().optional(),
    adapterVersion: z.string().optional(),
    /** When the installed adapter recorded its install, when it reports one. */
    adapterInstalledAt: z.string().optional(),
    protocolVersion: z.number().optional(),
    /** The harness protocol this hub requires; always the current contract. */
    requiredProtocolVersion: z.number(),
    /** The adapter reports an older protocol and should be upgraded. */
    outdated: z.boolean(),
    /**
     * Whether an offline adapter should raise a warning. Defaults to true when an
     * older hub omits the field.
     */
    notifyWhenOffline: z.boolean().optional(),
    /**
     * Whether the connected adapter's harness answered its health check. Absent
     * while the adapter is offline or when reachability has not been checked.
     */
    harnessReachable: z.boolean().optional(),
    /** The adapter's last harness health error, when the harness is unreachable. */
    harnessError: z.string().optional(),
    /** When the adapter last checked the harness. */
    harnessCheckedAt: z.string().optional(),
    harnessVersion: z.string().optional(),
    capabilities: z.record(z.string(), z.unknown()).optional(),
    /** Live host sample; absent while the adapter is offline or does not report it. */
    resources: claraHostResourceMetricsSchema.optional(),
    credentialConfigured: z.boolean(),
    /** Where the installed adapter reports it came from, when it reports that. */
    registryId: z.string().optional(),
    provider: z.string().optional(),
    sourceUrl: z.string().optional(),
    /** Set when the connection was forgotten; only a permanent delete remains. */
    forgottenAt: z.string().optional(),
    lastTestAt: z.string().optional(),
    lastTestOk: z.boolean().optional(),
    lastTestError: z.string().optional(),
    lastSeenAt: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .meta({ id: 'ClaraHubHarness' })

export const claraHubHarnessPairingSchema = z
  .object({
    id: z.string(),
    kind: z.string(),
    label: z.string(),
    code: z.string(),
    transport: claraHubHarnessSetupModeSchema,
    /** Where the adapter will run, when the issuing flow named it. */
    installMethod: adapterInstallMethodSchema.optional(),
    wsUrl: z.string(),
    room: z.string(),
    fingerprint: z.string(),
    expiresAt: z.string(),
    createdAt: z.string(),
  })
  .meta({ id: 'ClaraHubHarnessPairing' })

export const claraHubHarnessStateSchema = z
  .object({
    configured: z.boolean(),
    paired: z.number(),
    online: z.number(),
    /** Online adapters whose harness is not reachable. Defaults to zero. */
    unreachable: z.number().optional(),
    desired: z.boolean(),
    effective: z.boolean(),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraHubHarnessState' })

export const claraHubRelayDeploymentCustomDomainSchema = z
  .object({
    hostname: z.string(),
    zoneId: z.string(),
    domainId: z.string(),
    /** The custom hostname answered its relay health check. */
    ready: z.boolean(),
  })
  .meta({ id: 'ClaraHubRelayDeploymentCustomDomain' })

export const claraHubRelayDeploymentSchema = z
  .object({
    /** Compiled into this hub build. */
    available: z.boolean(),
    /** The relay target was created by the panel deployment flow. */
    managed: z.boolean(),
    /** The current relay configuration is owned by the environment or a file. */
    envManaged: z.boolean(),
    connected: z.boolean(),
    tokenStored: z.boolean(),
    accountId: z.string().optional(),
    accountName: z.string().optional(),
    scriptName: z.string().optional(),
    hostname: z.string().optional(),
    deployedAt: z.string().optional(),
    reachable: z.boolean().optional(),
    /** Preview/version URLs are enabled for the deployed Worker. */
    previewUrls: z.boolean().optional(),
    /** Attached Worker custom domain, when one was requested. */
    customDomain: claraHubRelayDeploymentCustomDomainSchema.optional(),
    /** The workers.dev host was turned off after the custom host went live. */
    disableWorkersDev: z.boolean().optional(),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraHubRelayDeployment' })

export const claraHubRelayTransportSchema = z
  .object({
    configured: z.boolean(),
    url: z.string().optional(),
    room: z.string().optional(),
    status: claraHubRelayStatusSchema,
    desired: z.boolean(),
    effective: z.boolean(),
    agentTokenConfigured: z.boolean(),
    /** Where each relay value came from; absent while unconfigured. */
    urlSource: claraHubValueSourceSchema.optional(),
    roomSource: claraHubValueSourceSchema.optional(),
    agentTokenSource: claraHubValueSourceSchema.optional(),
    /** At least one relay value comes from the environment. */
    envManaged: z.boolean().optional(),
    /** The panel may replace the room with a fresh random value. */
    roomRegeneratable: z.boolean().optional(),
    connectedSince: z.string().optional(),
    lastChangedAt: z.string().optional(),
    reconnectAttempts: z.number().optional(),
    lastError: z.string().optional(),
    /** When another hub last connected to this room; epoch milliseconds. */
    replacedAt: z.number().optional(),
    error: z.string().optional(),
    /** Present when the optional Cloudflare deployment feature is built in. */
    cloudflare: claraHubRelayDeploymentSchema.optional(),
  })
  .meta({ id: 'ClaraHubRelayTransport' })

export const claraHubLocalTransportSchema = z
  .object({
    host: z.string(),
    port: z.number(),
    url: z.string(),
    /** The configured access mode, when the hub reports one. */
    access: claraHubLocalAccessModeSchema.optional(),
    /** Every address the listener actually bound. */
    bindHosts: z.array(z.string()).optional(),
    /** Concrete dialable addresses, with loopback first. */
    addresses: z.array(claraHubLocalAddressSchema).optional(),
    /** The Docker bridge address a local container can use, when one exists. */
    containerUrl: z.string().optional(),
    connections: z.number(),
    desired: z.boolean(),
    active: z.boolean(),
    effective: z.boolean(),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraHubLocalTransport' })

export const claraHubClientInfoSchema = z
  .object({
    sid: z.string(),
    transport: claraHubConnectionTransportSchema,
    kind: claraHubClientKindSchema,
    deviceId: z.string().optional(),
    deviceLabel: z.string().optional(),
    /** Present on `adapter` sessions. */
    adapterId: z.string().optional(),
    /** Present on `adapter` sessions; the stable harness identity. */
    harnessId: z.string().optional(),
    deviceClass: claraHubDeviceClassSchema.optional(),
    connectedAt: z.string(),
    lastSeenAt: z.string(),
    idleMs: z.number(),
    /** Requests in flight right now. */
    requests: z.number(),
    /**
     * Lifetime counters for this session. Absent while traffic monitoring is
     * off, so an idle agent cannot be mistaken for an unused one.
     */
    bytesIn: z.number().optional(),
    bytesOut: z.number().optional(),
    requestsTotal: z.number().optional(),
    holdPhone: z.boolean(),
  })
  .meta({ id: 'ClaraHubClientInfo' })

export const claraHubDeviceInfoSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    /** Panel-set display name that overrides the enrolled label when present. */
    alias: z.string().optional(),
    fingerprint: z.string(),
    createdAt: z.string(),
    lastSeenAt: z.string().optional(),
    transport: claraHubTransportSchema.optional(),
    deviceClass: claraHubDeviceClassSchema.optional(),
    liveSessions: z.number(),
    revokedAt: z.string().optional(),
  })
  .meta({ id: 'ClaraHubDeviceInfo' })

export const claraHubPushInfoSchema = z
  .object({
    enabled: z.boolean(),
    desired: z.boolean(),
    effective: z.boolean(),
    subscriptions: z.number(),
    failing: z.number(),
    /** The VAPID key pair loaded, independent of subscription storage. */
    vapidConfigured: z.boolean(),
    /** False when the subscriptions file could not be read or written. */
    storageAvailable: z.boolean(),
    /** Present when subscriptions.json could not be read or written. */
    storageError: z.string().optional(),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraHubPushInfo' })

export const claraHubFeatureControlSchema = z
  .object({
    name: claraHubFeatureNameSchema,
    configured: z.boolean(),
    desired: z.boolean(),
    effective: z.boolean(),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraHubFeatureControl' })

export const claraHubMonitoringControlSchema = z
  .object({
    enabled: z.boolean(),
  })
  .meta({ id: 'ClaraHubMonitoringControl' })

export const claraHubSyncControlSchema = z
  .object({
    enabled: z.boolean(),
    /** How often paired clients check for settings changes. */
    intervalMs: z.number(),
  })
  .meta({ id: 'ClaraHubSyncControl' })

export const claraHubHistoryMaintenanceControlSchema = z
  .object({
    status: z.enum(['running', 'succeeded', 'failed']),
    lastRunAt: z.number(),
    lastFinishedAt: z.number().optional(),
    lastError: z.string().optional(),
  })
  .meta({ id: 'ClaraHubHistoryMaintenanceControl' })

/** Hub-wide retained history capture and maintenance state. */
export const claraHubHistoryControlSchema = z
  .object({
    enabled: z.boolean(),
    /** Days a thread stays archived before its active segment is sealed; 0 disables. */
    archiveSealDays: z.number(),
    /** Days saved history is kept before removal; 0 disables. */
    retentionDays: z.number(),
    /** Last scheduled archive-sealing and retention pass, when one has run. */
    maintenance: claraHubHistoryMaintenanceControlSchema.optional(),
  })
  .meta({ id: 'ClaraHubHistoryControl' })

/**
 * Hub-owned Case settings as the panel reads them. The panel writes the same
 * shape back without `warning`, which the hub derives from the last summary
 * attempt.
 */
export const claraHubCasesControlSchema = z
  .object({
    enabled: z.boolean(),
    /** Follow the primary thread's adapter/model, or use a fixed target. */
    target: claraHubCasesTargetSchema,
    /** Adapter credential id when `target` is `fixed`. */
    adapterId: z.string(),
    provider: z.string(),
    model: z.string(),
    /** Primary thread user turns before a draft Case becomes active. */
    userTurnThreshold: z.number(),
    /** Assistant messages between debounced summaries. */
    assistantMessageInterval: z.number(),
    /** Optional minimum gap between summary runs, in milliseconds. */
    minSummaryIntervalMs: z.number().optional(),
    /**
     * Set when the configured target failed. Summaries pause until the target is
     * fixed; the hub never falls back because tokens would be spent.
     */
    warning: z.string().optional(),
  })
  .meta({ id: 'ClaraHubCasesControl' })

export const claraHubRoutingControlSchema = z
  .object({
    workspace: z.string(),
    scopes: z.array(claraRoutingScopeSchema),
    /** Present when the engine is unreachable or a scope could not be read. */
    warning: z.string().optional(),
  })
  .meta({ id: 'ClaraHubRoutingControl' })

export const claraHubOrchestrationControlSchema = z
  .object({
    /** Whether this hub should keep a local service running. */
    desired: z.boolean(),
    /** True while the orchestrator health endpoint answers. */
    effective: z.boolean(),
    state: claraHubOrchestrationStateSchema,
    url: z.string(),
    pid: z.number().optional(),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraHubOrchestrationControl' })

export const claraHubControlsSchema = z
  .object({
    stopped: z.boolean(),
    features: z.array(claraHubFeatureControlSchema),
    monitoring: claraHubMonitoringControlSchema,
    sync: claraHubSyncControlSchema,
    orchestration: claraHubOrchestrationControlSchema,
    /** Opt-in log-backed thread history capture. */
    history: claraHubHistoryControlSchema.optional(),
    /** Present when this hub implements hub-owned Case management. */
    cases: claraHubCasesControlSchema.optional(),
    /** Present when this hub can manage engine routing defaults. */
    routing: claraHubRoutingControlSchema.optional(),
  })
  .meta({ id: 'ClaraHubControls' })

export const claraHubSyncStatsSchema = z
  .object({
    namespaces: z.number(),
    entries: z.number(),
    liveEntries: z.number(),
    tombstones: z.number(),
    bytes: z.number(),
  })
  .meta({ id: 'ClaraHubSyncStats' })

export const claraHubStorageEntrySchema = z
  .object({
    key: claraHubStorageKeySchema,
    label: z.string(),
    path: z.string(),
    exists: z.boolean(),
    readable: z.boolean().optional(),
    writable: z.boolean(),
    bytes: z.number().optional(),
    modifiedAt: z.string().optional(),
    mode: z.string().optional(),
    status: claraHubHealthSchema,
    detail: z.string().optional(),
    schemaVersion: z.number().optional(),
    sync: claraHubSyncStatsSchema.optional(),
  })
  .meta({ id: 'ClaraHubStorageEntry' })

export const claraHubTrafficTotalsSchema = z
  .object({
    bytesIn: z.number(),
    bytesOut: z.number(),
    framesIn: z.number(),
    framesOut: z.number(),
    requests: z.number(),
    sessionsOpened: z.number(),
    sessionsClosed: z.number(),
  })
  .meta({ id: 'ClaraHubTrafficTotals' })

export const claraHubTrafficTransportSchema = z
  .object({
    bytesIn: z.number(),
    bytesOut: z.number(),
    framesIn: z.number(),
    framesOut: z.number(),
    requests: z.number(),
  })
  .meta({ id: 'ClaraHubTrafficTransport' })

export const claraHubTrafficRateSchema = z
  .object({
    /** Length of the window the rate is measured over. */
    windowMs: z.number(),
    bytesInPerSecond: z.number(),
    bytesOutPerSecond: z.number(),
    requestsPerMinute: z.number(),
    errorsPerMinute: z.number(),
  })
  .meta({ id: 'ClaraHubTrafficRate' })

/** One minute of traffic, oldest first. */
export const claraHubTrafficSampleSchema = z
  .object({
    at: z.string(),
    bytesIn: z.number(),
    bytesOut: z.number(),
    requests: z.number(),
    errors: z.number(),
  })
  .meta({ id: 'ClaraHubTrafficSample' })

export const claraHubTrafficPeakSchema = z
  .object({
    bytesIn: z.number(),
    bytesOut: z.number(),
    requests: z.number(),
    errors: z.number(),
  })
  .meta({ id: 'ClaraHubTrafficPeak' })

/** Error counters named for what the hub observed, never for payload contents. */
export const claraHubTrafficErrorsSchema = z
  .object({
    handshake: z.number(),
    crypto: z.number(),
    orphan: z.number(),
    dropped: z.number(),
    refused: z.number(),
    limited: z.number(),
    upstream: z.number(),
    expired: z.number(),
    misrouted: z.number(),
  })
  .meta({ id: 'ClaraHubTrafficErrors' })

export const claraHubTrafficByTransportSchema = z
  .object({
    local: claraHubTrafficTransportSchema,
    relay: claraHubTrafficTransportSchema,
  })
  .meta({ id: 'ClaraHubTrafficByTransport' })

export const claraHubTrafficSchema = z
  .object({
    enabled: z.boolean(),
    /** When the current measurement window started; absent while off. */
    since: z.string().optional(),
    windowMs: z.number(),
    /** True until the first complete minute has been measured. */
    warmup: z.boolean(),
    totals: claraHubTrafficTotalsSchema,
    rate: claraHubTrafficRateSchema,
    errors: claraHubTrafficErrorsSchema,
    peak: claraHubTrafficPeakSchema,
    series: z.array(claraHubTrafficSampleSchema),
    byTransport: claraHubTrafficByTransportSchema,
    /** Signals that crossed the spike threshold on the last complete minute. */
    spike: z.array(claraHubTrafficSpikeSchema),
  })
  .meta({ id: 'ClaraHubTraffic' })

export const claraHubLogEventSchema = z
  .object({
    at: z.string(),
    level: claraHubLogLevelSchema,
    message: z.string(),
  })
  .meta({ id: 'ClaraHubLogEvent' })

export const claraHubLogsSchema = z
  .object({
    generatedAt: z.string(),
    events: z.array(claraHubLogEventSchema),
  })
  .meta({ id: 'ClaraHubLogs' })

/**
 * The hub's read-only status snapshot. It mirrors the panel snapshot sections
 * but leaves logs and panel auth to their own endpoints.
 */
export const claraHubStatusSchema = z
  .object({
    apiVersion: z.number(),
    generatedAt: z.string(),
    agent: claraHubAgentInfoSchema,
    config: claraHubConfigInfoSchema,
    harness: claraHubHarnessStateSchema,
    harnesses: z.array(claraHubHarnessSchema),
    harnessPairings: z.array(claraHubHarnessPairingSchema).optional(),
    local: claraHubLocalTransportSchema,
    relay: claraHubRelayTransportSchema,
    clients: z.array(claraHubClientInfoSchema),
    devices: z.array(claraHubDeviceInfoSchema),
    push: claraHubPushInfoSchema,
    controls: claraHubControlsSchema,
    storage: z.array(claraHubStorageEntrySchema),
    traffic: claraHubTrafficSchema,
  })
  .meta({ id: 'ClaraHubStatus' })

export type ClaraHubValueSource = z.infer<typeof claraHubValueSourceSchema>
export type ClaraHubHealth = z.infer<typeof claraHubHealthSchema>
export type ClaraHubDeviceClass = z.infer<typeof claraHubDeviceClassSchema>
export type ClaraHubTransport = z.infer<typeof claraHubTransportSchema>
export type ClaraHubConnectionTransport = z.infer<typeof claraHubConnectionTransportSchema>
export type ClaraHubClientKind = z.infer<typeof claraHubClientKindSchema>
export type ClaraHubRelayStatus = z.infer<typeof claraHubRelayStatusSchema>
export type ClaraHubLocalAccessMode = z.infer<typeof claraHubLocalAccessModeSchema>
export type ClaraHubHarnessSetupMode = z.infer<typeof claraHubHarnessSetupModeSchema>
export type ClaraHubFeatureName = z.infer<typeof claraHubFeatureNameSchema>
export type ClaraHubCasesTarget = z.infer<typeof claraHubCasesTargetSchema>
export type ClaraHubOrchestrationState = z.infer<typeof claraHubOrchestrationStateSchema>
export type ClaraHubStorageKey = z.infer<typeof claraHubStorageKeySchema>
export type ClaraHubTrafficSpike = z.infer<typeof claraHubTrafficSpikeSchema>
export type ClaraHubLogLevel = z.infer<typeof claraHubLogLevelSchema>
export type ClaraHubAgentInfo = z.infer<typeof claraHubAgentInfoSchema>
export type ClaraHubLocalAddress = z.infer<typeof claraHubLocalAddressSchema>
export type ClaraHubConfigInfo = z.infer<typeof claraHubConfigInfoSchema>
export type ClaraHubHarness = z.infer<typeof claraHubHarnessSchema>
export type ClaraHubHarnessPairing = z.infer<typeof claraHubHarnessPairingSchema>
export type ClaraHubHarnessState = z.infer<typeof claraHubHarnessStateSchema>
export type ClaraHubRelayDeploymentCustomDomain = z.infer<
  typeof claraHubRelayDeploymentCustomDomainSchema
>
export type ClaraHubRelayDeployment = z.infer<typeof claraHubRelayDeploymentSchema>
export type ClaraHubRelayTransport = z.infer<typeof claraHubRelayTransportSchema>
export type ClaraHubLocalTransport = z.infer<typeof claraHubLocalTransportSchema>
export type ClaraHubClientInfo = z.infer<typeof claraHubClientInfoSchema>
export type ClaraHubDeviceInfo = z.infer<typeof claraHubDeviceInfoSchema>
export type ClaraHubPushInfo = z.infer<typeof claraHubPushInfoSchema>
export type ClaraHubFeatureControl = z.infer<typeof claraHubFeatureControlSchema>
export type ClaraHubMonitoringControl = z.infer<typeof claraHubMonitoringControlSchema>
export type ClaraHubSyncControl = z.infer<typeof claraHubSyncControlSchema>
export type ClaraHubHistoryMaintenanceControl = z.infer<
  typeof claraHubHistoryMaintenanceControlSchema
>
export type ClaraHubHistoryControl = z.infer<typeof claraHubHistoryControlSchema>
export type ClaraHubCasesControl = z.infer<typeof claraHubCasesControlSchema>
export type ClaraHubRoutingControl = z.infer<typeof claraHubRoutingControlSchema>
export type ClaraHubOrchestrationControl = z.infer<typeof claraHubOrchestrationControlSchema>
export type ClaraHubControls = z.infer<typeof claraHubControlsSchema>
export type ClaraHubSyncStats = z.infer<typeof claraHubSyncStatsSchema>
export type ClaraHubStorageEntry = z.infer<typeof claraHubStorageEntrySchema>
export type ClaraHubTrafficTotals = z.infer<typeof claraHubTrafficTotalsSchema>
export type ClaraHubTrafficTransport = z.infer<typeof claraHubTrafficTransportSchema>
export type ClaraHubTrafficRate = z.infer<typeof claraHubTrafficRateSchema>
export type ClaraHubTrafficSample = z.infer<typeof claraHubTrafficSampleSchema>
export type ClaraHubTrafficPeak = z.infer<typeof claraHubTrafficPeakSchema>
export type ClaraHubTrafficErrors = z.infer<typeof claraHubTrafficErrorsSchema>
export type ClaraHubTrafficByTransport = z.infer<typeof claraHubTrafficByTransportSchema>
export type ClaraHubTraffic = z.infer<typeof claraHubTrafficSchema>
export type ClaraHubLogEvent = z.infer<typeof claraHubLogEventSchema>
export type ClaraHubLogs = z.infer<typeof claraHubLogsSchema>
export type ClaraHubStatus = z.infer<typeof claraHubStatusSchema>
