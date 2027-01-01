import type {
  ApiInfo,
  ClaraAgentListOutput,
  ClaraArtifactListOutput,
  ClaraArtifactReadOutput,
  ClaraCommandListOutput,
  ClaraDirectory,
  ClaraDirectoryListOutput,
  ClaraEvent,
  ClaraFileFindOutput,
  ClaraFileListOutput,
  ClaraFileReadOutput,
  ClaraClientsSnapshot,
  ClaraClosingStopRequest,
  ClaraClosingWork,
  ClaraForm,
  ClaraAdapterInstallManifestResponse,
  ClaraDeviceAliasResponse,
  ClaraDeviceMutationResponse,
  ClaraDevicePairingCancelResponse,
  ClaraDevicePairingRequest,
  ClaraDevicePairingResponse,
  ClaraDevicesResponse,
  ClaraDevicesRevokeAllResponse,
  ClaraHarnessConnection,
  ClaraHarnessPairingCancelResponse,
  ClaraHarnessPairingRequest,
  ClaraHarnessPairingResponse,
  ClaraHubLogs,
  ClaraHubStatus,
  ClaraHubFeatureName,
  ClaraHubFeatureUpdate,
  ClaraHubAgentStoppedUpdate,
  ClaraHubMonitoringUpdate,
  ClaraHubSyncUpdate,
  ClaraHubControlsResponse,
  ClaraHubConfigResponse,
  ClaraHubConfigUpdate,
  ClaraHubRelayUpdate,
  ClaraHubRelayMutationResponse,
  ClaraHubPushStorageResponse,
  ClaraHubCloudflareAccountsRequest,
  ClaraHubCloudflareAccountsResponse,
  ClaraHubCloudflareZonesRequest,
  ClaraHubCloudflareZonesResponse,
  ClaraHubCloudflareDeployRequest,
  ClaraHubCloudflareDeployResponse,
  ClaraHubCloudflareForgetResponse,
  ClaraHubHistoryUpdate,
  ClaraHubSnoozeSettings,
  ClaraHubYoloSettings,
  ClaraHubThreadResumeSettings,
  ClaraThreadMonitorQuery,
  ClaraThreadMonitorResponse,
  ClaraLocation,
  ClaraModelFavorites,
  ClaraModelFavoritesUpdate,
  ClaraModelListOutput,
  ClaraModelRef,
  ClaraPanelAuthStatus,
  ClaraPanelLoginRequest,
  ClaraPanelLoginResult,
  ClaraPanelLogoutResult,
  ClaraPanelPasswordChangeRequest,
  ClaraPanelSetupRequest,
  ClaraPermissionRequestListOutput,
  ClaraPermissionRule,
  ClaraAvailableProject,
  ClaraCaseCreateBody,
  ClaraCaseDetail,
  ClaraCaseListQuery,
  ClaraCaseLogCreateBody,
  ClaraCaseLogUpdateBody,
  ClaraCaseThreadsBody,
  ClaraCaseUpdateBody,
  ClaraCasesResponse,
  ClaraProject,
  ClaraPlanUsageOutput,
  ClaraUsageReminderCancelOutput,
  ClaraUsageReminderCreate,
  ClaraUsageReminderListOutput,
  ClaraUsageReminderOutput,
  ClaraProviderListOutput,
  ClaraReferenceListOutput,
  ClaraRegistryCatalog,
  ClaraRegistrySourceCreate,
  ClaraRegistrySourceResponse,
  ClaraRegistrySourceUpdate,
  ClaraRegistrySources,
  ClaraRoutingCatalog,
  ClaraRoutingDefaults,
  ClaraRoutingUpdate,
  ClaraActivityThreadsResponse,
  ClaraRunningToolsResponse,
  ClaraHistoryThreadsResponse,
  ClaraServerInfo,
  ClaraThread,
  ClaraThreadActiveOutput,
  ClaraThreadWaitingOutput,
  ClaraThreadInboxCompaction,
  ClaraThreadInboxInfo,
  ClaraThreadInboxSynthetic,
  ClaraThreadInboxUser,
  ClaraThreadInterruptResponse,
  ClaraThreadMessage,
  ClaraThreadMessageType,
  ClaraThreadMessagesResponse,
  ClaraThreadMetadata,
  ClaraThreadMode,
  ClaraThreadModes,
  ClaraThreadNotes,
  ClaraThreadNotesUpdate,
  ClaraThreadStars,
  ClaraThreadRetractResult,
  ClaraThreadArchiveInput,
  ClaraThreadArchiveResponse,
  ClaraThreadSignalsResponse,
  ClaraThreadsResponse,
  ClaraSkillListOutput,
  ClaraSpace,
  ClaraSpaceArchiveResult,
  ClaraProjectDeleteResult,
  ClaraProjectMoveResult,
  ClaraSpaceDeleteResult,
  ClaraThemeCatalog,
  ClaraThemeFile,
  ClaraVcsBaseOutput,
  ClaraVcsDiffOutput,
  ClaraVcsGetOutput,
  ClaraVcsStatusOutput,
  ClaraVcsSummaryOutput,
  GitCommit,
  GitLogQuery,
  LabServiceStatus,
  ClaraAdapterInstallJob,
  ClaraAdapterInstallJobCancelResponse,
  ClaraAdapterInstallJobInput,
  ClaraHarnessMutationResponse,
  ClaraHarnessOfflineAlertsRequest,
  ClaraHarnessTestResult,
  ClaraHarnessUpdateResult,
  ClaraHarnessRunnerAction,
  ClaraHarnessRunnerDetails,
  ClaraHarnessRunnerStatus,
  ClaraHarnessRunnerWorkspaceRequest,
  ClaraInstallInfo,
  ClaraInstallHarnesses,
  ClaraInstallTargets,
  ClaraHostAdapterAction,
  ClaraHostAdapterActionResponse,
  ClaraInterfaceAction,
  ClaraInterfaceKind,
  ClaraInterfaceMutationRequest,
  ClaraInterfaceMutationResponse,
  ClaraInterfacesResponse,
  ClaraOrchestrationResponse,
  ClaraOrchestrationUpdate,
  ClaraRunnerAction,
  ClaraRunnerActionRequest,
  ClaraRunnerLogsResponse,
  ClaraRunnerReport,
  ClaraServiceAction,
  ClaraServiceLogsResponse,
  ClaraServiceSnapshot,
  ClaraServicesResponse,
  ClaraSshLinkInput,
  ClaraSshLinkList,
  ClaraSshLinkLogsResponse,
  ClaraSshLinkRemoveResponse,
  ClaraSshLinkResponse,
  ClaraSshLinkUpdate,
  VoiceCapabilities,
  VoiceSpeechEvent,
  VoiceSpeechRequest,
  VoiceSpeechStopResponse,
} from '@clara/api-contract'

export type RequestOptions = {
  readonly signal?: AbortSignal
  readonly headers?: RequestInit['headers']
  /** Reports every chunk a streaming response receives, including keepalive comments. */
  readonly onActivity?: () => void
}

export type ClaraEventSubscribeOptions = RequestOptions & {
  /** The paired harness whose events to stream; omit for hub-wide public events. */
  readonly harnessID?: string
}

export type ClaraLocationInput = {
  readonly location?: {
    readonly directory?: string
  }
  /** The paired harness that owns the location. */
  readonly harnessID?: string
}

/** Context-free catalog reads must name their harness. */
export type ClaraCatalogInput = {
  readonly harnessID: string
}

/** Directory-scoped catalog reads still name the harness they belong to. */
export type ClaraLocatedCatalogInput = ClaraLocationInput & {
  readonly harnessID: string
}

export type ClaraSpaceListInput = {
  readonly archived?: boolean
}

export type ClaraSpaceCreateInput = {
  readonly name?: string
  readonly icon?: Record<string, unknown>
  readonly startupScript?: string
}

export type ClaraSpaceUpdateInput = {
  readonly spaceID: string
  readonly name?: string
  readonly icon?: Record<string, unknown>
  readonly startupScript?: string
  readonly defaultProjectID?: string | null
}

export type ClaraSpaceDeleteInput = {
  readonly spaceID: string
  readonly mode?: 'propagate' | 'disconnect'
}

export type ClaraAvailableProjectInput = {
  readonly spaceID: string
  readonly harnessID: string
}

export type ClaraProjectCreateInput = {
  readonly spaceID: string
  readonly directory: string
  readonly label?: string
  /** Attach the folder to an existing project with a different path. */
  readonly projectID?: string
  /** Keep another copy of a known repository as its own project. */
  readonly separate?: boolean
} & (
  | {
      /** Bind every harness on a device that is already in the space. */
      readonly hostID: string
      readonly harnessID?: undefined
    }
  | { readonly harnessID: string; readonly hostID?: undefined }
)

export type ClaraSpaceDeviceInput = { readonly spaceID: string; readonly hostID: string }

export type ClaraProjectDeviceInput = ClaraSpaceDeviceInput & { readonly projectID: string }

export type ClaraProjectMergeInput = {
  readonly spaceID: string
  /** The project that stays. */
  readonly projectID: string
  /** The project whose locations, threads, and Cases move. */
  readonly from: string
}

export type ClaraProjectMoveInput = {
  /** The space the project is in. */
  readonly spaceID: string
  readonly projectID: string
  readonly targetSpaceID: string
}

export type ClaraProjectRelinkInput = ClaraProjectDeviceInput & {
  /** The folder the project uses on this device today. */
  readonly from: string
  readonly directory: string
  /** Accept a folder that holds a different repository. */
  readonly force?: boolean
}

export type ClaraProjectUpdateInput = {
  readonly spaceID: string
  readonly projectID: string
  readonly name?: string
  readonly defaultLocationID?: string | null
  /** Stop offering to merge this copy of a repository. */
  readonly keepSeparate?: boolean
}

export type ClaraProjectDeleteInput = {
  readonly spaceID: string
  readonly projectID: string
  /** `disconnect` (the default) only unlinks; `propagate` also erases threads. */
  readonly mode?: 'propagate' | 'disconnect'
}

export type ClaraProjectLocationRemoveInput = {
  readonly spaceID: string
  readonly projectID: string
  readonly locationID: string
}

export type ClaraProjectLocationUpdateInput = {
  readonly spaceID: string
  readonly projectID: string
  readonly locationID: string
  readonly directory?: string
  readonly canonical?: string | null
  readonly label?: string | null
}

export type ClaraActivityThreadsInput = {
  /** Restrict the result to one Clara space. */
  readonly space?: string
  /** Bypass the hub's activity caches for a manual refresh. */
  readonly refresh?: boolean
}

export type ClaraRunningToolsInput = {
  /** Restrict the result to these Clara spaces. Omit for every paired harness. */
  readonly spaces?: readonly string[]
  /** Reconcile with the harnesses instead of using the snapshot cache. */
  readonly refresh?: boolean
}

export type ClaraHistoryThreadsInput = {
  /** Restrict to one capture state. */
  readonly status?: 'pending' | 'ready' | 'incomplete'
  readonly space?: string
  readonly project?: string
  readonly harnessID?: string
}

export type ClaraHistoryCaptureInput = {
  readonly threadID: string
}

export type ClaraCaseListInput = ClaraCaseListQuery

export type ClaraCaseCreateInput = ClaraCaseCreateBody

export type ClaraCaseUpdateInput = ClaraCaseUpdateBody & {
  readonly caseID: string
}

export type ClaraCaseThreadsInput = ClaraCaseThreadsBody & {
  readonly caseID: string
}

export type ClaraCaseThreadRemoveInput = {
  readonly caseID: string
  readonly harnessID: string
  readonly threadID: string
}

export type ClaraCaseLogCreateInput = ClaraCaseLogCreateBody & {
  readonly caseID: string
}

export type ClaraCaseLogUpdateInput = ClaraCaseLogUpdateBody & {
  readonly caseID: string
  readonly logID: string
}

export type ClaraCaseLogRemoveInput = {
  readonly caseID: string
  readonly logID: string
}

export type ClaraCaseAgentToken = {
  readonly id: string
  readonly token: string
}

export type ClaraCaseAgentTokenCreateInput = {
  readonly harnessID: string
  readonly threadID: string
  readonly name: string
}

/** The verified registry coordinates of one theme file. */
export type ClaraThemeFileInput = {
  readonly registryId: string
  readonly provider: string
  readonly product: string
  readonly version: string
  /** The file reference from the version manifest; nested paths are allowed. */
  readonly file: string
}

export type ClaraPromptMentionInput = {
  readonly start: number
  readonly end: number
  readonly text: string
}

export type ClaraPromptFileInput = {
  readonly uri: string
  readonly name?: string
  readonly description?: string
  readonly mention?: ClaraPromptMentionInput
}

export type ClaraPromptAgentInput = {
  readonly name: string
  readonly mention?: ClaraPromptMentionInput
}

export type ClaraPromptSkillInput = {
  readonly id: string
  readonly mention?: ClaraPromptMentionInput
}

export type ClaraThreadListInput = {
  readonly limit?: number
  readonly order?: 'asc' | 'desc'
  readonly search?: string
  readonly parentID?: string | null
  readonly archived?: boolean
  readonly directory?: string
  /** One Clara project (a directory grouped across harnesses). */
  readonly project?: string
  /** One Clara space; fans out across every project in it. */
  readonly space?: string
  readonly harnessID?: string
  readonly subpath?: string
  readonly cursor?: string
}

export type ClaraThreadActiveInput = {
  readonly harnessID?: string
}

export type ClaraThreadSignalsInput = {
  readonly threads: ReadonlyArray<{
    readonly threadID: string
    /** The thread's `time.updated`; the hub caches signals against it. */
    readonly updated: number
  }>
}

export type ClaraThreadCreateInput = {
  readonly id?: string | null
  readonly parentID?: string | null
  readonly title?: string | null
  readonly agent?: string | null
  readonly mode?: 'plan' | 'act' | null
  readonly modeID?: string | null
  readonly model?: ClaraModelRef | null
  /** Hub-owned routing field; stripped before the request reaches the adapter. */
  readonly harnessID?: string
  /** Hub-owned routing hint for the Space the new thread belongs to. */
  readonly spaceID?: string
  /** Hub-owned routing hint for the Clara Project; stripped before the adapter sees it. */
  readonly projectID?: string
  /** Hub-owned routing hint for a Clara Location under the project; stripped before the adapter sees it. */
  readonly locationID?: string
  readonly location?: { readonly directory: string } | null
  readonly metadata?: ClaraThreadMetadata | null
  readonly permissions?: readonly ClaraPermissionRule[] | null
}

export type ClaraThreadUpdateInput = {
  readonly threadID: string
  readonly title?: string
  readonly metadata?: ClaraThreadMetadata
  readonly permissions?: readonly ClaraPermissionRule[]
  readonly archived?: boolean
  /** Hub-owned marker; the adapter never receives it. */
  readonly unread?: boolean
}

export type ClaraThreadNotesInput = {
  readonly threadID: string
}

export type ClaraThreadStarsInput = {
  threadID: string
}

export type ClaraThreadStarInput = {
  threadID: string
  messageID: string
}

export type ClaraArtifactListInput = {
  readonly threadID: string
}

export type ClaraArtifactReadInput = {
  readonly threadID: string
  readonly artifactID: string
  /** The exact bytes as base64, instead of a capped text preview. */
  readonly raw?: boolean
}

export type ClaraThreadNotesUpdateInput = ClaraThreadNotesUpdate & {
  readonly threadID: string
}

export type ClaraThreadForkInput = {
  readonly threadID: string
  readonly before?: string
}

export type ClaraThreadMoveInput = {
  readonly threadID: string
  readonly directory: string
  readonly delivery?: 'steer' | 'queue'
}

export type ClaraThreadViewInput = {
  readonly threadID: string
  /** The idle time the viewer saw; omit it to clear only a manual unread mark. */
  readonly idle?: number
}

export type ClaraThreadPromptInput = {
  readonly threadID: string
  readonly id?: string | null
  readonly text: string
  readonly files?: readonly ClaraPromptFileInput[]
  readonly agents?: readonly ClaraPromptAgentInput[]
  readonly skills?: readonly ClaraPromptSkillInput[]
  readonly metadata?: ClaraThreadMetadata
  readonly delivery?: 'steer' | 'queue' | null
  readonly resume?: boolean | null
}

export type ClaraThreadSyntheticInput = {
  readonly threadID: string
  readonly id?: string | null
  readonly text: string
  readonly description?: string | null
  readonly metadata?: ClaraThreadMetadata
  readonly delivery?: 'steer' | 'queue' | null
  readonly resume?: boolean | null
}

export type ClaraThreadCommandInput = {
  readonly threadID: string
  readonly name: string
  readonly text: string
  readonly files?: readonly ClaraPromptFileInput[]
  readonly agents?: readonly ClaraPromptAgentInput[]
  readonly skills?: readonly ClaraPromptSkillInput[]
  readonly delivery?: 'steer' | 'queue'
}

export type ClaraThreadInterruptInput = {
  readonly threadID: string
  readonly resume?: boolean
  /** The app is closing, so the hub may resume this thread when it reopens. */
  readonly reason?: 'client-closed'
}

/** Stop the run that owns this message and roll the thread back to it. */
export type ClaraThreadRetractInput = {
  readonly threadID: string
  readonly messageID: string
  /** Restore tracked files changed by the removed turns. Defaults to false. */
  readonly files?: boolean
}

export type ClaraThreadCompactInput = {
  readonly threadID: string
  readonly id?: string
  readonly delivery?: 'steer' | 'queue'
}

export type ClaraThreadSwitchAgentInput = {
  readonly threadID: string
  readonly agent: string
}

export type ClaraThreadSwitchModeInput = {
  readonly threadID: string
  readonly mode?: 'plan' | 'act'
  readonly optionID?: string
}

export type ClaraThreadSwitchModelInput = {
  readonly threadID: string
  readonly model: ClaraModelRef
}

export type ClaraMessageListInput = {
  readonly threadID: string
  readonly limit?: number
  readonly order?: 'asc' | 'desc'
  readonly cursor?: string
  readonly type?: ClaraThreadMessageType
  /** `all` also returns superseded log records with `superseded` flags. */
  readonly view?: 'current' | 'all'
  /** Alias for `view: 'all'`. */
  readonly includeSuperseded?: boolean
}

export type ClaraThreadFormListInput = {
  readonly threadID: string
}

export type ClaraThreadFormReplyInput = {
  readonly threadID: string
  readonly formID: string
  readonly answer: Record<string, string | number | boolean | string[]>
}

export type ClaraThreadFormCancelInput = {
  readonly threadID: string
  readonly formID: string
  readonly message?: string
}

export type ClaraThreadInboxListInput = {
  readonly threadID: string
}

export type ClaraThreadInboxCancelInput = {
  readonly threadID: string
  readonly inboxID: string
}

export type ClaraPermissionReplyInput = {
  readonly threadID: string
  readonly requestID: string
  readonly decision: 'once' | 'always' | 'reject'
  readonly message?: string
}

export type ClaraDirectoryListInput = {
  readonly harnessID: string
  readonly path?: string
}

export type ClaraDirectoryCreateInput = {
  readonly harnessID: string
  readonly parent: string
  readonly path: string
}

export type ClaraFileFindInput = {
  readonly location?: {
    readonly directory?: string
  }
  readonly harnessID?: string
  readonly query: string
  readonly type?: 'file' | 'directory'
  readonly limit?: number
}

export type ClaraFileListInput = {
  readonly location?: {
    readonly directory?: string
  }
  readonly harnessID?: string
  readonly path?: string
}

export type ClaraFileReadInput = {
  readonly location?: {
    readonly directory?: string
  }
  readonly harnessID?: string
  readonly path: string
}

export type ClaraVcsDiffInput = {
  readonly location?: {
    readonly directory?: string
  }
  readonly harnessID?: string
  readonly mode: 'working' | 'branch' | 'committed'
  readonly base?: string
  readonly context?: number
}

/**
 * The Clara SDK surface. Method names mirror the harness client so call sites
 * stay mechanical, but every value crossing this boundary is a Clara DTO.
 */
export type ClaraClient = {
  server: {
    info: (input: ClaraCatalogInput, options?: RequestOptions) => Promise<ClaraServerInfo>
    status: (options?: RequestOptions) => Promise<ApiInfo>
    openapi: (options?: RequestOptions) => Promise<Record<string, unknown>>
  }
  panelAuth: {
    status: (options?: RequestOptions) => Promise<ClaraPanelAuthStatus>
    login: (
      input: ClaraPanelLoginRequest,
      options?: RequestOptions
    ) => Promise<ClaraPanelLoginResult>
    setup: (
      input: ClaraPanelSetupRequest,
      options?: RequestOptions
    ) => Promise<ClaraPanelLoginResult>
    changePassword: (
      input: ClaraPanelPasswordChangeRequest,
      options?: RequestOptions
    ) => Promise<ClaraPanelLoginResult>
    logout: (options?: RequestOptions) => Promise<ClaraPanelLogoutResult>
  }
  hub: {
    status: (options?: RequestOptions) => Promise<ClaraHubStatus>
    logs: (options?: RequestOptions) => Promise<ClaraHubLogs>
  }
  controls: {
    get: (options?: RequestOptions) => Promise<ClaraHubControlsResponse>
    setFeature: (
      input: { readonly feature: ClaraHubFeatureName } & ClaraHubFeatureUpdate,
      options?: RequestOptions
    ) => Promise<ClaraHubControlsResponse>
    setStopped: (
      input: ClaraHubAgentStoppedUpdate,
      options?: RequestOptions
    ) => Promise<ClaraHubControlsResponse>
    setMonitoring: (
      input: ClaraHubMonitoringUpdate,
      options?: RequestOptions
    ) => Promise<ClaraHubControlsResponse>
    setSync: (
      input: ClaraHubSyncUpdate,
      options?: RequestOptions
    ) => Promise<ClaraHubControlsResponse>
  }
  config: {
    get: (options?: RequestOptions) => Promise<ClaraHubConfigResponse>
    update: (
      input: ClaraHubConfigUpdate,
      options?: RequestOptions
    ) => Promise<ClaraHubConfigResponse>
  }
  relay: {
    update: (
      input: ClaraHubRelayUpdate,
      options?: RequestOptions
    ) => Promise<ClaraHubRelayMutationResponse>
    clear: (options?: RequestOptions) => Promise<ClaraHubRelayMutationResponse>
    regenerateRoom: (options?: RequestOptions) => Promise<ClaraHubRelayMutationResponse>
  }
  cloudflare: {
    accounts: (
      input: ClaraHubCloudflareAccountsRequest,
      options?: RequestOptions
    ) => Promise<ClaraHubCloudflareAccountsResponse>
    zones: (
      input: ClaraHubCloudflareZonesRequest,
      options?: RequestOptions
    ) => Promise<ClaraHubCloudflareZonesResponse>
    deploy: (
      input: ClaraHubCloudflareDeployRequest,
      options?: RequestOptions
    ) => Promise<ClaraHubCloudflareDeployResponse>
    forget: (options?: RequestOptions) => Promise<ClaraHubCloudflareForgetResponse>
  }
  push: {
    reloadStorage: (options?: RequestOptions) => Promise<ClaraHubPushStorageResponse>
    resetStorage: (options?: RequestOptions) => Promise<ClaraHubPushStorageResponse>
  }
  clients: {
    status: (options?: RequestOptions) => Promise<ClaraClientsSnapshot>
  }
  devices: {
    list: (options?: RequestOptions) => Promise<ClaraDevicesResponse>
    createPairing: (
      input: ClaraDevicePairingRequest,
      options?: RequestOptions
    ) => Promise<ClaraDevicePairingResponse>
    cancelPairing: (
      input: { readonly pairingId: string },
      options?: RequestOptions
    ) => Promise<ClaraDevicePairingCancelResponse>
    setAlias: (
      input: { readonly id: string; readonly alias: string | null },
      options?: RequestOptions
    ) => Promise<ClaraDeviceAliasResponse>
    revoke: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraDeviceMutationResponse>
    revokeAll: (options?: RequestOptions) => Promise<ClaraDevicesRevokeAllResponse>
    purge: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraDeviceMutationResponse>
  }
  activity: {
    threads: (
      input?: ClaraActivityThreadsInput,
      options?: RequestOptions
    ) => Promise<ClaraActivityThreadsResponse>
    runningTools: (
      input?: ClaraRunningToolsInput,
      options?: RequestOptions
    ) => Promise<ClaraRunningToolsResponse>
  }
  history: {
    threads: (
      input?: ClaraHistoryThreadsInput,
      options?: RequestOptions
    ) => Promise<ClaraHistoryThreadsResponse>
    capture: (input: ClaraHistoryCaptureInput, options?: RequestOptions) => Promise<void>
    settings: (options?: RequestOptions) => Promise<ClaraHubControlsResponse>
    updateSettings: (
      input: ClaraHubHistoryUpdate,
      options?: RequestOptions
    ) => Promise<ClaraHubControlsResponse>
    clearThread: (input: { readonly threadID: string }, options?: RequestOptions) => Promise<void>
    clear: (options?: RequestOptions) => Promise<{ cleared: number }>
  }
  yolo: {
    settings: (options?: RequestOptions) => Promise<ClaraHubYoloSettings>
    updateSettings: (
      input: ClaraHubYoloSettings,
      options?: RequestOptions
    ) => Promise<ClaraHubYoloSettings>
  }
  snooze: {
    settings: (options?: RequestOptions) => Promise<ClaraHubSnoozeSettings>
    updateSettings: (
      input: ClaraHubSnoozeSettings,
      options?: RequestOptions
    ) => Promise<ClaraHubSnoozeSettings>
  }
  threadResume: {
    settings: (options?: RequestOptions) => Promise<ClaraHubThreadResumeSettings>
    updateSettings: (
      input: ClaraHubThreadResumeSettings,
      options?: RequestOptions
    ) => Promise<ClaraHubThreadResumeSettings>
    /** Tell the hub a client is back, so threads it ended on close may resume. */
    clientOpened: (options?: RequestOptions) => Promise<void>
  }
  cases: {
    list: (input?: ClaraCaseListInput, options?: RequestOptions) => Promise<ClaraCasesResponse>
    create: (input: ClaraCaseCreateInput, options?: RequestOptions) => Promise<ClaraCaseDetail>
    get: (input: { readonly caseID: string }, options?: RequestOptions) => Promise<ClaraCaseDetail>
    update: (input: ClaraCaseUpdateInput, options?: RequestOptions) => Promise<ClaraCaseDetail>
    close: (
      input: { readonly caseID: string },
      options?: RequestOptions
    ) => Promise<ClaraCaseDetail>
    reopen: (
      input: { readonly caseID: string },
      options?: RequestOptions
    ) => Promise<ClaraCaseDetail>
    remove: (input: { readonly caseID: string }, options?: RequestOptions) => Promise<void>
    addThreads: (input: ClaraCaseThreadsInput, options?: RequestOptions) => Promise<ClaraCaseDetail>
    removeThread: (
      input: ClaraCaseThreadRemoveInput,
      options?: RequestOptions
    ) => Promise<ClaraCaseDetail>
    addLog: (input: ClaraCaseLogCreateInput, options?: RequestOptions) => Promise<ClaraCaseDetail>
    updateLog: (
      input: ClaraCaseLogUpdateInput,
      options?: RequestOptions
    ) => Promise<ClaraCaseDetail>
    removeLog: (
      input: ClaraCaseLogRemoveInput,
      options?: RequestOptions
    ) => Promise<ClaraCaseDetail>
    createAgentToken: (
      input: ClaraCaseAgentTokenCreateInput,
      options?: RequestOptions
    ) => Promise<ClaraCaseAgentToken>
    revokeAgentToken: (
      input: { readonly tokenID: string },
      options?: RequestOptions
    ) => Promise<void>
  }
  routing: {
    get: (input?: { workspace?: string }, options?: RequestOptions) => Promise<ClaraRoutingDefaults>
    update: (input: ClaraRoutingUpdate, options?: RequestOptions) => Promise<ClaraRoutingDefaults>
    catalog: (
      input: { adapterId: string },
      options?: RequestOptions
    ) => Promise<ClaraRoutingCatalog>
  }
  registry: {
    sources: (
      input?: { refresh?: boolean },
      options?: RequestOptions
    ) => Promise<ClaraRegistrySources>
    source: (
      input: { id: string },
      options?: RequestOptions
    ) => Promise<ClaraRegistrySourceResponse>
    add: (
      input: ClaraRegistrySourceCreate,
      options?: RequestOptions
    ) => Promise<ClaraRegistrySources>
    update: (
      input: { id: string } & ClaraRegistrySourceUpdate,
      options?: RequestOptions
    ) => Promise<ClaraRegistrySources>
    remove: (input: { id: string }, options?: RequestOptions) => Promise<ClaraRegistrySources>
    check: (input: { id: string }, options?: RequestOptions) => Promise<ClaraRegistrySourceResponse>
    catalog: (
      input?: { refresh?: boolean },
      options?: RequestOptions
    ) => Promise<ClaraRegistryCatalog>
  }
  theme: {
    catalog: (options?: RequestOptions) => Promise<ClaraThemeCatalog>
    file: (input: ClaraThemeFileInput, options?: RequestOptions) => Promise<ClaraThemeFile>
  }
  lab: {
    service: (options?: RequestOptions) => Promise<LabServiceStatus>
    startService: (options?: RequestOptions) => Promise<LabServiceStatus>
    restartService: (options?: RequestOptions) => Promise<LabServiceStatus>
  }
  harness: {
    list: (options?: RequestOptions) => Promise<ClaraHarnessConnection[]>
    manifest: (
      kind: string,
      options?: RequestOptions
    ) => Promise<ClaraAdapterInstallManifestResponse>
    test: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraHarnessTestResult>
    update: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraHarnessUpdateResult>
    /** Read the device runner on the machine that runs one adapter. */
    runner: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraHarnessRunnerStatus>
    /** Ask one adapter to start or stop its device runner request. */
    runnerAction: (
      input: { readonly id: string; readonly action: ClaraHarnessRunnerAction },
      options?: RequestOptions
    ) => Promise<ClaraHarnessRunnerStatus>
    /** Read the full runner report of one adapter's machine, on demand. */
    runnerDetails: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraHarnessRunnerDetails>
    /** Stop serving one workspace on the adapter's machine. */
    stopRunnerWorkspace: (
      input: { readonly id: string } & ClaraHarnessRunnerWorkspaceRequest,
      options?: RequestOptions
    ) => Promise<ClaraHarnessRunnerDetails>
    runnerLogs: (
      input: { readonly id: string; readonly tail?: number },
      options?: RequestOptions
    ) => Promise<ClaraRunnerLogsResponse>
    setOfflineAlerts: (
      input: { readonly id: string } & ClaraHarnessOfflineAlertsRequest,
      options?: RequestOptions
    ) => Promise<ClaraHarnessMutationResponse>
    forget: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraHarnessMutationResponse>
    remove: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraHarnessMutationResponse>
    pairing: {
      create: (
        input: ClaraHarnessPairingRequest,
        options?: RequestOptions
      ) => Promise<ClaraHarnessPairingResponse>
      cancel: (
        input: { readonly id: string },
        options?: RequestOptions
      ) => Promise<ClaraHarnessPairingCancelResponse>
    }
  }
  install: {
    info: (input?: { refresh?: boolean }, options?: RequestOptions) => Promise<ClaraInstallInfo>
    targets: (options?: RequestOptions) => Promise<ClaraInstallTargets>
    harnesses: (options?: RequestOptions) => Promise<ClaraInstallHarnesses>
    startJob: (
      input: ClaraAdapterInstallJobInput,
      options?: RequestOptions
    ) => Promise<ClaraAdapterInstallJob>
    job: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraAdapterInstallJob>
    cancelJob: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraAdapterInstallJobCancelResponse>
  }
  sshLinks: {
    list: (options?: RequestOptions) => Promise<ClaraSshLinkList>
    get: (input: { readonly id: string }, options?: RequestOptions) => Promise<ClaraSshLinkResponse>
    create: (input: ClaraSshLinkInput, options?: RequestOptions) => Promise<ClaraSshLinkResponse>
    update: (
      input: { readonly id: string } & ClaraSshLinkUpdate,
      options?: RequestOptions
    ) => Promise<ClaraSshLinkResponse>
    remove: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraSshLinkRemoveResponse>
    open: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraSshLinkResponse>
    close: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraSshLinkResponse>
    refresh: (
      input: { readonly id: string },
      options?: RequestOptions
    ) => Promise<ClaraSshLinkResponse>
    startAdapter: (
      input: { readonly id: string; readonly harnessId: string },
      options?: RequestOptions
    ) => Promise<ClaraSshLinkResponse>
    stopAdapter: (
      input: { readonly id: string; readonly harnessId: string },
      options?: RequestOptions
    ) => Promise<ClaraSshLinkResponse>
    logs: (
      input: {
        readonly id: string
        readonly source?: 'link' | 'adapter'
        readonly harnessId?: string
        readonly limit?: number
      },
      options?: RequestOptions
    ) => Promise<ClaraSshLinkLogsResponse>
  }
  orchestration: {
    get: (options?: RequestOptions) => Promise<ClaraOrchestrationResponse>
    update: (
      input: ClaraOrchestrationUpdate,
      options?: RequestOptions
    ) => Promise<ClaraOrchestrationResponse>
  }
  services: {
    list: (options?: RequestOptions) => Promise<ClaraServicesResponse>
    action: (
      input: {
        readonly name: Exclude<ClaraServiceSnapshot['name'], 'hub'>
        readonly action: ClaraServiceAction
      },
      options?: RequestOptions
    ) => Promise<ClaraServicesResponse>
    logs: (
      input: { readonly name: ClaraServiceSnapshot['name']; readonly tail?: number },
      options?: RequestOptions
    ) => Promise<ClaraServiceLogsResponse>
  }
  adapters: {
    action: (
      input: {
        readonly kind: string
        readonly action: ClaraHostAdapterAction
      },
      options?: RequestOptions
    ) => Promise<ClaraHostAdapterActionResponse>
  }
  interfaces: {
    list: (options?: RequestOptions) => Promise<ClaraInterfacesResponse>
    mutate: (
      input: {
        readonly kind: ClaraInterfaceKind
        readonly action: ClaraInterfaceAction
      } & ClaraInterfaceMutationRequest,
      options?: RequestOptions
    ) => Promise<ClaraInterfaceMutationResponse>
  }
  runners: {
    status: (
      input?: { readonly workspace?: string },
      options?: RequestOptions
    ) => Promise<ClaraRunnerReport>
    action: (
      input: { readonly action: ClaraRunnerAction } & ClaraRunnerActionRequest,
      options?: RequestOptions
    ) => Promise<ClaraRunnerReport>
    logs: (
      input?: { readonly tail?: number },
      options?: RequestOptions
    ) => Promise<ClaraRunnerLogsResponse>
  }
  space: {
    list: (input?: ClaraSpaceListInput, options?: RequestOptions) => Promise<ClaraSpace[]>
    get: (input: { readonly spaceID: string }, options?: RequestOptions) => Promise<ClaraSpace>
    create: (input?: ClaraSpaceCreateInput, options?: RequestOptions) => Promise<ClaraSpace>
    update: (input: ClaraSpaceUpdateInput, options?: RequestOptions) => Promise<ClaraSpace>
    archive: (
      input: { readonly spaceID: string },
      options?: RequestOptions
    ) => Promise<ClaraSpaceArchiveResult>
    unarchive: (
      input: { readonly spaceID: string },
      options?: RequestOptions
    ) => Promise<ClaraSpaceArchiveResult>
    remove: (
      input: ClaraSpaceDeleteInput,
      options?: RequestOptions
    ) => Promise<ClaraSpaceDeleteResult>
    sync: (input: { readonly spaceID: string }, options?: RequestOptions) => Promise<ClaraSpace>
    available: (
      input: ClaraAvailableProjectInput,
      options?: RequestOptions
    ) => Promise<ClaraAvailableProject[]>
    device: {
      add: (input: ClaraSpaceDeviceInput, options?: RequestOptions) => Promise<ClaraSpace>
      remove: (input: ClaraSpaceDeviceInput, options?: RequestOptions) => Promise<ClaraSpace>
    }
    project: {
      merge: (input: ClaraProjectMergeInput, options?: RequestOptions) => Promise<ClaraSpace>
      /** Move a project, with its Cases and threads, to another space. */
      move: (
        input: ClaraProjectMoveInput,
        options?: RequestOptions
      ) => Promise<ClaraProjectMoveResult>
      relink: (input: ClaraProjectRelinkInput, options?: RequestOptions) => Promise<ClaraSpace>
      removeDevice: (
        input: ClaraProjectDeviceInput,
        options?: RequestOptions
      ) => Promise<ClaraSpace>
      add: (input: ClaraProjectCreateInput, options?: RequestOptions) => Promise<ClaraSpace>
      update: (input: ClaraProjectUpdateInput, options?: RequestOptions) => Promise<ClaraProject>
      remove: (
        input: ClaraProjectDeleteInput,
        options?: RequestOptions
      ) => Promise<ClaraProjectDeleteResult>
      removeLocation: (
        input: ClaraProjectLocationRemoveInput,
        options?: RequestOptions
      ) => Promise<void>
      location: {
        update: (
          input: ClaraProjectLocationUpdateInput,
          options?: RequestOptions
        ) => Promise<ClaraProject>
      }
    }
  }
  location: {
    get: (input?: ClaraLocationInput, options?: RequestOptions) => Promise<ClaraLocation>
  }
  thread: {
    monitor: (
      input?: ClaraThreadMonitorQuery,
      options?: RequestOptions
    ) => Promise<ClaraThreadMonitorResponse>
    list: (input?: ClaraThreadListInput, options?: RequestOptions) => Promise<ClaraThreadsResponse>
    get: (input: { threadID: string }, options?: RequestOptions) => Promise<ClaraThread>
    create: (input?: ClaraThreadCreateInput, options?: RequestOptions) => Promise<ClaraThread>
    update: (input: ClaraThreadUpdateInput, options?: RequestOptions) => Promise<void>
    /** Archive many threads in one request; the response names the ones that failed. */
    archiveMany: (
      input: ClaraThreadArchiveInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadArchiveResponse>
    remove: (input: { threadID: string }, options?: RequestOptions) => Promise<void>
    fork: (input: ClaraThreadForkInput, options?: RequestOptions) => Promise<ClaraThread>
    move: (input: ClaraThreadMoveInput, options?: RequestOptions) => Promise<void>
    view: (input: ClaraThreadViewInput, options?: RequestOptions) => Promise<void>
    prompt: (
      input: ClaraThreadPromptInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadInboxUser>
    synthetic: (
      input: ClaraThreadSyntheticInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadInboxSynthetic>
    command: (input: ClaraThreadCommandInput, options?: RequestOptions) => Promise<void>
    interrupt: (
      input: ClaraThreadInterruptInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadInterruptResponse>
    retract: (
      input: ClaraThreadRetractInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadRetractResult>
    unretract: (input: { threadID: string }, options?: RequestOptions) => Promise<void>
    commitRetract: (input: { threadID: string }, options?: RequestOptions) => Promise<void>
    compact: (
      input: ClaraThreadCompactInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadInboxCompaction>
    switchAgent: (input: ClaraThreadSwitchAgentInput, options?: RequestOptions) => Promise<void>
    modes: (input: { threadID: string }, options?: RequestOptions) => Promise<ClaraThreadModes>
    switchMode: (
      input: ClaraThreadSwitchModeInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadMode>
    switchModel: (input: ClaraThreadSwitchModelInput, options?: RequestOptions) => Promise<void>
    context: (
      input: { threadID: string },
      options?: RequestOptions
    ) => Promise<ClaraThreadMessage[]>
    active: (
      input?: ClaraThreadActiveInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadActiveOutput>
    /** Everything still running across online harnesses, for a closing client. */
    closing: (options?: RequestOptions) => Promise<ClaraClosingWork>
    /** Stop some closing work and return what is still running. */
    stopClosing: (
      input: ClaraClosingStopRequest,
      options?: RequestOptions
    ) => Promise<ClaraClosingWork>
    waiting: (
      input?: { refresh?: boolean },
      options?: RequestOptions
    ) => Promise<ClaraThreadWaitingOutput>
    signals: (
      input: ClaraThreadSignalsInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadSignalsResponse>
    notes: {
      get: (input: ClaraThreadNotesInput, options?: RequestOptions) => Promise<ClaraThreadNotes>
      update: (
        input: ClaraThreadNotesUpdateInput,
        options?: RequestOptions
      ) => Promise<ClaraThreadNotes>
    }
    artifacts: {
      list: (
        input: ClaraArtifactListInput,
        options?: RequestOptions
      ) => Promise<ClaraArtifactListOutput>
      read: (
        input: ClaraArtifactReadInput,
        options?: RequestOptions
      ) => Promise<ClaraArtifactReadOutput>
    }
    stars: {
      get: (input: ClaraThreadStarsInput, options?: RequestOptions) => Promise<ClaraThreadStars>
      add: (input: ClaraThreadStarInput, options?: RequestOptions) => Promise<ClaraThreadStars>
      remove: (input: ClaraThreadStarInput, options?: RequestOptions) => Promise<ClaraThreadStars>
    }
    form: {
      list: (input: ClaraThreadFormListInput, options?: RequestOptions) => Promise<ClaraForm[]>
      reply: (input: ClaraThreadFormReplyInput, options?: RequestOptions) => Promise<void>
      cancel: (input: ClaraThreadFormCancelInput, options?: RequestOptions) => Promise<void>
    }
    inbox: {
      list: (
        input: ClaraThreadInboxListInput,
        options?: RequestOptions
      ) => Promise<ClaraThreadInboxInfo[]>
      cancel: (input: ClaraThreadInboxCancelInput, options?: RequestOptions) => Promise<void>
    }
  }
  message: {
    list: (
      input: ClaraMessageListInput,
      options?: RequestOptions
    ) => Promise<ClaraThreadMessagesResponse>
  }
  permission: {
    reply: (input: ClaraPermissionReplyInput, options?: RequestOptions) => Promise<void>
    request: {
      list: (
        input?: ClaraLocationInput,
        options?: RequestOptions
      ) => Promise<ClaraPermissionRequestListOutput>
    }
  }
  agent: {
    list: (input: ClaraCatalogInput, options?: RequestOptions) => Promise<ClaraAgentListOutput>
  }
  model: {
    list: (input: ClaraCatalogInput, options?: RequestOptions) => Promise<ClaraModelListOutput>
  }
  modelFavorites: {
    get: (options?: RequestOptions) => Promise<ClaraModelFavorites>
    update: (
      input: ClaraModelFavoritesUpdate,
      options?: RequestOptions
    ) => Promise<ClaraModelFavorites>
  }
  provider: {
    list: (input: ClaraCatalogInput, options?: RequestOptions) => Promise<ClaraProviderListOutput>
  }
  command: {
    list: (input: ClaraCatalogInput, options?: RequestOptions) => Promise<ClaraCommandListOutput>
  }
  skill: {
    list: (
      input: ClaraLocatedCatalogInput,
      options?: RequestOptions
    ) => Promise<ClaraSkillListOutput>
  }
  usage: {
    /** Subscription plan usage; `data` is null when the account has none to report. */
    get: (
      input: ClaraLocatedCatalogInput,
      options?: RequestOptions
    ) => Promise<ClaraPlanUsageOutput>
    /** Open reminders for limits on one paired adapter. */
    listReminders: (
      input: { harnessID: string },
      options?: RequestOptions
    ) => Promise<ClaraUsageReminderListOutput>
    /** Idempotently ask the hub to notify when this limit is usable again. */
    createReminder: (
      input: ClaraUsageReminderCreate,
      options?: RequestOptions
    ) => Promise<ClaraUsageReminderOutput>
    /** Cancel one open reminder. */
    cancelReminder: (
      id: string,
      options?: RequestOptions
    ) => Promise<ClaraUsageReminderCancelOutput>
  }
  reference: {
    list: (
      input: ClaraLocatedCatalogInput,
      options?: RequestOptions
    ) => Promise<ClaraReferenceListOutput>
  }
  directory: {
    list: (
      input: ClaraDirectoryListInput,
      options?: RequestOptions
    ) => Promise<ClaraDirectoryListOutput>
    create: (input: ClaraDirectoryCreateInput, options?: RequestOptions) => Promise<ClaraDirectory>
  }
  file: {
    find: (input: ClaraFileFindInput, options?: RequestOptions) => Promise<ClaraFileFindOutput>
    list: (input?: ClaraFileListInput, options?: RequestOptions) => Promise<ClaraFileListOutput>
    read: (input: ClaraFileReadInput, options?: RequestOptions) => Promise<ClaraFileReadOutput>
  }
  vcs: {
    get: (input?: ClaraLocationInput, options?: RequestOptions) => Promise<ClaraVcsGetOutput>
    base: (input?: ClaraLocationInput, options?: RequestOptions) => Promise<ClaraVcsBaseOutput>
    status: (input?: ClaraLocationInput, options?: RequestOptions) => Promise<ClaraVcsStatusOutput>
    summary: (
      input?: ClaraLocationInput,
      options?: RequestOptions
    ) => Promise<ClaraVcsSummaryOutput>
    diff: (input: ClaraVcsDiffInput, options?: RequestOptions) => Promise<ClaraVcsDiffOutput>
  }
  git: {
    log: (input: GitLogQuery, options?: RequestOptions) => Promise<GitCommit[]>
  }
  event: {
    subscribe: (options: ClaraEventSubscribeOptions) => AsyncIterable<ClaraEvent>
  }
  voice: {
    capabilities: (options?: RequestOptions) => Promise<VoiceCapabilities>
    speech: (input: VoiceSpeechRequest, options?: RequestOptions) => AsyncIterable<VoiceSpeechEvent>
    stop: (
      input: { readonly utteranceId: string },
      options?: RequestOptions
    ) => Promise<VoiceSpeechStopResponse>
  }
}

export type ClaraClientOptions = {
  fetch: typeof globalThis.fetch
  /** Base URL used to build request URLs. The fetch shim decides the transport. */
  baseUrl?: string
  /** Headers sent on every request, such as a loopback API bearer token. */
  headers?: RequestInit['headers']
}
