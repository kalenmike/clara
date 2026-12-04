import type {
  ApiInfo,
  ClaraAgentListOutput,
  ClaraCommandListOutput,
  ClaraEvent,
  ClaraFileFindOutput,
  ClaraFileListOutput,
  ClaraFileReadOutput,
  ClaraForm,
  ClaraAdapterInstallManifestResponse,
  ClaraHarnessConnection,
  ClaraHarnessPairingRequest,
  ClaraHarnessPairingResponse,
  ClaraLocation,
  ClaraModelListOutput,
  ClaraModelRef,
  ClaraPermissionRequestListOutput,
  ClaraPermissionRule,
  ClaraAvailableProject,
  ClaraProject,
  ClaraProviderListOutput,
  ClaraReferenceListOutput,
  ClaraActivitySessionsResponse,
  ClaraServerInfo,
  ClaraSession,
  ClaraSessionActiveOutput,
  ClaraSessionInboxCompaction,
  ClaraSessionInboxInfo,
  ClaraSessionInboxSynthetic,
  ClaraSessionInboxUser,
  ClaraSessionInterruptResponse,
  ClaraSessionMessage,
  ClaraSessionMessageType,
  ClaraSessionMessagesResponse,
  ClaraSessionMetadata,
  ClaraSessionRetractResult,
  ClaraSessionSignalsResponse,
  ClaraSessionsResponse,
  ClaraSkillListOutput,
  ClaraSpace,
  ClaraSpaceArchiveResult,
  ClaraSpaceDeleteResult,
  ClaraThemeCatalog,
  ClaraThemeFile,
  ClaraVcsBaseOutput,
  ClaraVcsDiffOutput,
  ClaraVcsGetOutput,
  ClaraVcsStatusOutput,
  ClaraWorktree,
  GitCommit,
  GitLogQuery,
} from '@clara/api-contract'

export type RequestOptions = {
  readonly signal?: AbortSignal
  readonly headers?: RequestInit['headers']
  /** Reports every chunk a streaming response receives, including keepalive comments. */
  readonly onActivity?: () => void
}

export type ClaraEventSubscribeOptions = RequestOptions & {
  /** The paired harness whose events to stream. */
  readonly harnessID: string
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
  readonly harnessID: string
  readonly directory: string
  readonly label?: string
  /** Attach the location to an existing project with a different path. */
  readonly projectID?: string
}

export type ClaraProjectUpdateInput = {
  readonly spaceID: string
  readonly projectID: string
  readonly name?: string
  readonly defaultLocationID?: string | null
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

export type ClaraActivitySessionsInput = {
  /** Restrict the result to one Clara space. */
  readonly space?: string
  /** Bypass the hub's activity caches for a manual refresh. */
  readonly refresh?: boolean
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

export type ClaraSessionListInput = {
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

export type ClaraSessionActiveInput = {
  readonly harnessID?: string
}

export type ClaraSessionSignalsInput = {
  readonly sessions: ReadonlyArray<{
    readonly sessionID: string
    /** The session's `time.updated`; the hub caches signals against it. */
    readonly updated: number
  }>
}

export type ClaraSessionCreateInput = {
  readonly id?: string | null
  readonly parentID?: string | null
  readonly title?: string | null
  readonly agent?: string | null
  readonly model?: ClaraModelRef | null
  /** Hub-owned routing field; stripped before the request reaches the adapter. */
  readonly harnessID?: string
  readonly location?: { readonly directory: string } | null
  readonly metadata?: ClaraSessionMetadata | null
  readonly permissions?: readonly ClaraPermissionRule[] | null
}

export type ClaraSessionUpdateInput = {
  readonly sessionID: string
  readonly title?: string
  readonly metadata?: ClaraSessionMetadata
  readonly permissions?: readonly ClaraPermissionRule[]
  readonly archived?: boolean
  /** Hub-owned marker; the adapter never receives it. */
  readonly unread?: boolean
}

export type ClaraSessionForkInput = {
  readonly sessionID: string
  readonly before?: string
}

export type ClaraSessionMoveInput = {
  readonly sessionID: string
  readonly directory: string
  readonly delivery?: 'steer' | 'queue'
}

export type ClaraSessionViewInput = {
  readonly sessionID: string
  readonly idle: number
}

export type ClaraSessionPromptInput = {
  readonly sessionID: string
  readonly id?: string | null
  readonly text: string
  readonly files?: readonly ClaraPromptFileInput[]
  readonly agents?: readonly ClaraPromptAgentInput[]
  readonly skills?: readonly ClaraPromptSkillInput[]
  readonly metadata?: ClaraSessionMetadata
  readonly delivery?: 'steer' | 'queue' | null
  readonly resume?: boolean | null
}

export type ClaraSessionSyntheticInput = {
  readonly sessionID: string
  readonly id?: string | null
  readonly text: string
  readonly description?: string | null
  readonly metadata?: ClaraSessionMetadata
  readonly delivery?: 'steer' | 'queue' | null
  readonly resume?: boolean | null
}

export type ClaraSessionCommandInput = {
  readonly sessionID: string
  readonly name: string
  readonly text: string
  readonly files?: readonly ClaraPromptFileInput[]
  readonly agents?: readonly ClaraPromptAgentInput[]
  readonly skills?: readonly ClaraPromptSkillInput[]
  readonly delivery?: 'steer' | 'queue'
}

export type ClaraSessionInterruptInput = {
  readonly sessionID: string
  readonly resume?: boolean
}

/** Stop the run that owns this message and roll the session back to it. */
export type ClaraSessionRetractInput = {
  readonly sessionID: string
  readonly messageID: string
  /** Restore tracked files changed by the removed turns. Defaults to false. */
  readonly files?: boolean
}

export type ClaraSessionCompactInput = {
  readonly sessionID: string
  readonly id?: string
  readonly delivery?: 'steer' | 'queue'
}

export type ClaraSessionSwitchAgentInput = {
  readonly sessionID: string
  readonly agent: string
}

export type ClaraSessionSwitchModelInput = {
  readonly sessionID: string
  readonly model: ClaraModelRef
}

export type ClaraMessageListInput = {
  readonly sessionID: string
  readonly limit?: number
  readonly order?: 'asc' | 'desc'
  readonly cursor?: string
  readonly type?: ClaraSessionMessageType
}

export type ClaraSessionFormListInput = {
  readonly sessionID: string
}

export type ClaraSessionFormReplyInput = {
  readonly sessionID: string
  readonly formID: string
  readonly answer: Record<string, string | number | boolean | string[]>
}

export type ClaraSessionFormCancelInput = {
  readonly sessionID: string
  readonly formID: string
  readonly message?: string
}

export type ClaraSessionInboxListInput = {
  readonly sessionID: string
}

export type ClaraSessionInboxCancelInput = {
  readonly sessionID: string
  readonly inboxID: string
}

export type ClaraPermissionReplyInput = {
  readonly sessionID: string
  readonly requestID: string
  readonly decision: 'once' | 'always' | 'reject'
  readonly message?: string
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

export type ClaraWorktreeListInput = {
  readonly spaceID?: string
  readonly projectID?: string
}

export type ClaraWorktreeRefreshInput = {
  readonly spaceID?: string
  readonly projectID?: string
  readonly harnessID?: string
  readonly harnessProjectID?: string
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
  activity: {
    sessions: (
      input?: ClaraActivitySessionsInput,
      options?: RequestOptions
    ) => Promise<ClaraActivitySessionsResponse>
  }
  theme: {
    catalog: (options?: RequestOptions) => Promise<ClaraThemeCatalog>
    file: (input: ClaraThemeFileInput, options?: RequestOptions) => Promise<ClaraThemeFile>
  }
  harness: {
    list: (options?: RequestOptions) => Promise<ClaraHarnessConnection[]>
    manifest: (
      kind: string,
      options?: RequestOptions
    ) => Promise<ClaraAdapterInstallManifestResponse>
    pairing: {
      create: (
        input: ClaraHarnessPairingRequest,
        options?: RequestOptions
      ) => Promise<ClaraHarnessPairingResponse>
    }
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
    project: {
      add: (input: ClaraProjectCreateInput, options?: RequestOptions) => Promise<ClaraSpace>
      update: (input: ClaraProjectUpdateInput, options?: RequestOptions) => Promise<ClaraProject>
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
  session: {
    list: (
      input?: ClaraSessionListInput,
      options?: RequestOptions
    ) => Promise<ClaraSessionsResponse>
    get: (input: { sessionID: string }, options?: RequestOptions) => Promise<ClaraSession>
    create: (input?: ClaraSessionCreateInput, options?: RequestOptions) => Promise<ClaraSession>
    update: (input: ClaraSessionUpdateInput, options?: RequestOptions) => Promise<void>
    remove: (input: { sessionID: string }, options?: RequestOptions) => Promise<void>
    fork: (input: ClaraSessionForkInput, options?: RequestOptions) => Promise<ClaraSession>
    move: (input: ClaraSessionMoveInput, options?: RequestOptions) => Promise<void>
    view: (input: ClaraSessionViewInput, options?: RequestOptions) => Promise<void>
    prompt: (
      input: ClaraSessionPromptInput,
      options?: RequestOptions
    ) => Promise<ClaraSessionInboxUser>
    synthetic: (
      input: ClaraSessionSyntheticInput,
      options?: RequestOptions
    ) => Promise<ClaraSessionInboxSynthetic>
    command: (input: ClaraSessionCommandInput, options?: RequestOptions) => Promise<void>
    interrupt: (
      input: ClaraSessionInterruptInput,
      options?: RequestOptions
    ) => Promise<ClaraSessionInterruptResponse>
    retract: (
      input: ClaraSessionRetractInput,
      options?: RequestOptions
    ) => Promise<ClaraSessionRetractResult>
    unretract: (input: { sessionID: string }, options?: RequestOptions) => Promise<void>
    commitRetract: (input: { sessionID: string }, options?: RequestOptions) => Promise<void>
    compact: (
      input: ClaraSessionCompactInput,
      options?: RequestOptions
    ) => Promise<ClaraSessionInboxCompaction>
    switchAgent: (input: ClaraSessionSwitchAgentInput, options?: RequestOptions) => Promise<void>
    switchModel: (input: ClaraSessionSwitchModelInput, options?: RequestOptions) => Promise<void>
    context: (
      input: { sessionID: string },
      options?: RequestOptions
    ) => Promise<ClaraSessionMessage[]>
    active: (
      input?: ClaraSessionActiveInput,
      options?: RequestOptions
    ) => Promise<ClaraSessionActiveOutput>
    signals: (
      input: ClaraSessionSignalsInput,
      options?: RequestOptions
    ) => Promise<ClaraSessionSignalsResponse>
    form: {
      list: (input: ClaraSessionFormListInput, options?: RequestOptions) => Promise<ClaraForm[]>
      reply: (input: ClaraSessionFormReplyInput, options?: RequestOptions) => Promise<void>
      cancel: (input: ClaraSessionFormCancelInput, options?: RequestOptions) => Promise<void>
    }
    inbox: {
      list: (
        input: ClaraSessionInboxListInput,
        options?: RequestOptions
      ) => Promise<ClaraSessionInboxInfo[]>
      cancel: (input: ClaraSessionInboxCancelInput, options?: RequestOptions) => Promise<void>
    }
  }
  message: {
    list: (
      input: ClaraMessageListInput,
      options?: RequestOptions
    ) => Promise<ClaraSessionMessagesResponse>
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
  reference: {
    list: (
      input: ClaraLocatedCatalogInput,
      options?: RequestOptions
    ) => Promise<ClaraReferenceListOutput>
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
    diff: (input: ClaraVcsDiffInput, options?: RequestOptions) => Promise<ClaraVcsDiffOutput>
  }
  worktree: {
    list: (input?: ClaraWorktreeListInput, options?: RequestOptions) => Promise<ClaraWorktree[]>
    refresh: (input: ClaraWorktreeRefreshInput, options?: RequestOptions) => Promise<void>
  }
  git: {
    log: (input: GitLogQuery, options?: RequestOptions) => Promise<GitCommit[]>
  }
  event: {
    subscribe: (options: ClaraEventSubscribeOptions) => AsyncIterable<ClaraEvent>
  }
}

export type ClaraClientOptions = {
  fetch: typeof globalThis.fetch
  /** Base URL used to build request URLs. The fetch shim decides the transport. */
  baseUrl?: string
}
