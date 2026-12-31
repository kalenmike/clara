import type {
  ClaraArtifactListOutput,
  ClaraArtifactReadOutput,
  ApiInfo,
  ClaraAgentListOutput,
  ClaraCommandListOutput,
  ClaraDirectory,
  ClaraDirectoryListOutput,
  ClaraFileFindOutput,
  ClaraFileListOutput,
  ClaraFileReadOutput,
  ClaraClientsSnapshot,
  ClaraClosingWork,
  ClaraForm,
  ClaraHistoryThreadsResponse,
  ClaraAdapterInstallManifestResponse,
  ClaraAdapterInstallJob,
  ClaraAdapterInstallJobCancelResponse,
  ClaraHarnessMutationResponse,
  ClaraHarnessOfflineAlertsRequest,
  ClaraHarnessTestResult,
  ClaraHarnessUpdateResult,
  ClaraHarnessRunnerDetails,
  ClaraHarnessRunnerStatus,
  ClaraHarnessRunnerWorkspaceRequest,
  ClaraInstallInfo,
  ClaraInstallHarnesses,
  ClaraInstallTargets,
  ClaraHostAdapterActionResponse,
  ClaraInterfaceMutationResponse,
  ClaraInterfacesResponse,
  ClaraOrchestrationResponse,
  ClaraRunnerLogsResponse,
  ClaraRunnerReport,
  ClaraServiceLogsResponse,
  ClaraServicesResponse,
  ClaraSshLinkList,
  ClaraSshLinkLogsResponse,
  ClaraSshLinkRemoveResponse,
  ClaraSshLinkResponse,
  ClaraDeviceAliasResponse,
  ClaraDeviceMutationResponse,
  ClaraDevicePairingCancelResponse,
  ClaraDevicePairingResponse,
  ClaraDevicesResponse,
  ClaraDevicesRevokeAllResponse,
  ClaraHarnessConnection,
  ClaraHarnessPairingCancelResponse,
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
  ClaraModelListOutput,
  ClaraPanelAuthStatus,
  ClaraPanelLoginRequest,
  ClaraPanelLoginResult,
  ClaraPanelLogoutResult,
  ClaraPanelPasswordChangeRequest,
  ClaraPanelSetupRequest,
  ClaraPermissionRequestListOutput,
  ClaraAvailableProject,
  ClaraCaseDetail,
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
  ClaraThreadMessagesResponse,
  ClaraThreadMode,
  ClaraThreadModes,
  ClaraThreadNotes,
  ClaraThreadStars,
  ClaraThreadRetractResult,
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
  LabServiceStatus,
  VoiceCapabilities,
  VoiceSpeechRequest,
  VoiceSpeechStopResponse,
} from '@clara/api-contract'
import { ClaraApiError } from './errors.ts'
import { queryString } from './query.ts'
import { subscribeEvents } from './sse.ts'
import { streamVoiceSpeech } from './voice.ts'
import type {
  ClaraCaseAgentToken,
  ClaraClient,
  ClaraClientOptions,
  ClaraThemeFileInput,
  ClaraThreadStarInput,
  RequestOptions,
} from './types.ts'

export function createClaraClient(options: ClaraClientOptions): ClaraClient {
  const baseUrl = options.baseUrl ?? 'http://clara.api'
  const fetch = options.fetch
  const defaultHeaders = new Headers(options.headers)

  async function request<T>(
    method: string,
    path: string,
    init: {
      query?: Record<string, unknown>
      body?: unknown
      options?: RequestOptions
    } = {}
  ): Promise<T> {
    const url = new URL(`${path}${queryString(init.query ?? {})}`, baseUrl)
    const headers = new Headers(defaultHeaders)
    if (init.options?.headers) {
      for (const [name, value] of new Headers(init.options.headers)) headers.set(name, value)
    }
    let body: string | undefined
    if (init.body !== undefined) {
      headers.set('content-type', 'application/json')
      body = JSON.stringify(init.body)
    }

    const response = await fetch(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
      signal: init.options?.signal,
    })
    if (!response.ok) throw await ClaraApiError.from(response)
    if (response.status === 204 || response.status === 205) return undefined as T
    const text = await response.text()
    if (!text) return undefined as T
    return JSON.parse(text) as T
  }

  return {
    server: {
      info: (input, requestOptions) =>
        request<ClaraServerInfo>('GET', '/v1/harness/info', {
          query: { harnessID: input.harnessID },
          options: requestOptions,
        }),
      status: (requestOptions) => request<ApiInfo>('GET', '/v1/info', { options: requestOptions }),
      openapi: (requestOptions) =>
        request<Record<string, unknown>>('GET', '/openapi.json', { options: requestOptions }),
    },
    panelAuth: {
      status: (requestOptions) =>
        request<ClaraPanelAuthStatus>('GET', '/v1/panel-auth/status', {
          options: requestOptions,
        }),
      login: (input: ClaraPanelLoginRequest, requestOptions) =>
        request<ClaraPanelLoginResult>('POST', '/v1/panel-auth/login', {
          body: input,
          options: requestOptions,
        }),
      setup: (input: ClaraPanelSetupRequest, requestOptions) =>
        request<ClaraPanelLoginResult>('POST', '/v1/panel-auth/setup', {
          body: input,
          options: requestOptions,
        }),
      changePassword: (input: ClaraPanelPasswordChangeRequest, requestOptions) =>
        request<ClaraPanelLoginResult>('POST', '/v1/panel-auth/password', {
          body: input,
          options: requestOptions,
        }),
      logout: (requestOptions) =>
        request<ClaraPanelLogoutResult>('DELETE', '/v1/panel-auth/login', {
          options: requestOptions,
        }),
    },
    hub: {
      status: (requestOptions) =>
        request<ClaraHubStatus>('GET', '/v1/status', { options: requestOptions }),
      logs: (requestOptions) =>
        request<ClaraHubLogs>('GET', '/v1/logs', { options: requestOptions }),
    },
    controls: {
      get: (requestOptions) =>
        request<ClaraHubControlsResponse>('GET', '/v1/controls', { options: requestOptions }),
      setFeature: (
        input: { feature: ClaraHubFeatureName } & ClaraHubFeatureUpdate,
        requestOptions
      ) =>
        request<ClaraHubControlsResponse>(
          'PUT',
          `/v1/features/${encodeURIComponent(input.feature)}`,
          { body: { enabled: input.enabled }, options: requestOptions }
        ),
      setStopped: (input: ClaraHubAgentStoppedUpdate, requestOptions) =>
        request<ClaraHubControlsResponse>('PUT', '/v1/agent/stopped', {
          body: input,
          options: requestOptions,
        }),
      setMonitoring: (input: ClaraHubMonitoringUpdate, requestOptions) =>
        request<ClaraHubControlsResponse>('PUT', '/v1/monitoring', {
          body: input,
          options: requestOptions,
        }),
      setSync: (input: ClaraHubSyncUpdate, requestOptions) =>
        request<ClaraHubControlsResponse>('PUT', '/v1/sync', {
          body: input,
          options: requestOptions,
        }),
    },
    config: {
      get: (requestOptions) =>
        request<ClaraHubConfigResponse>('GET', '/v1/config', { options: requestOptions }),
      update: (input: ClaraHubConfigUpdate, requestOptions) =>
        request<ClaraHubConfigResponse>('PATCH', '/v1/config', {
          body: input,
          options: requestOptions,
        }),
    },
    relay: {
      update: (input: ClaraHubRelayUpdate, requestOptions) =>
        request<ClaraHubRelayMutationResponse>('PUT', '/v1/relay', {
          body: input,
          options: requestOptions,
        }),
      clear: (requestOptions) =>
        request<ClaraHubRelayMutationResponse>('DELETE', '/v1/relay', {
          options: requestOptions,
        }),
      regenerateRoom: (requestOptions) =>
        request<ClaraHubRelayMutationResponse>('POST', '/v1/relay/room', {
          options: requestOptions,
        }),
    },
    cloudflare: {
      accounts: (input: ClaraHubCloudflareAccountsRequest, requestOptions) =>
        request<ClaraHubCloudflareAccountsResponse>('POST', '/v1/relay/cloudflare/accounts', {
          body: input,
          options: requestOptions,
        }),
      zones: (input: ClaraHubCloudflareZonesRequest, requestOptions) =>
        request<ClaraHubCloudflareZonesResponse>('POST', '/v1/relay/cloudflare/zones', {
          body: input,
          options: requestOptions,
        }),
      deploy: (input: ClaraHubCloudflareDeployRequest, requestOptions) =>
        request<ClaraHubCloudflareDeployResponse>('POST', '/v1/relay/cloudflare/deploy', {
          body: input,
          options: requestOptions,
        }),
      forget: (requestOptions) =>
        request<ClaraHubCloudflareForgetResponse>('DELETE', '/v1/relay/cloudflare', {
          options: requestOptions,
        }),
    },
    push: {
      reloadStorage: (requestOptions) =>
        request<ClaraHubPushStorageResponse>('POST', '/v1/push/storage/reload', {
          options: requestOptions,
        }),
      resetStorage: (requestOptions) =>
        request<ClaraHubPushStorageResponse>('POST', '/v1/push/storage/reset', {
          options: requestOptions,
        }),
    },
    clients: {
      status: (requestOptions) =>
        request<ClaraClientsSnapshot>('GET', '/v1/clients', { options: requestOptions }),
    },
    devices: {
      list: (requestOptions) =>
        request<ClaraDevicesResponse>('GET', '/v1/devices', { options: requestOptions }),
      createPairing: (input, requestOptions) =>
        request<ClaraDevicePairingResponse>('POST', '/v1/devices/pairings', {
          body: input,
          options: requestOptions,
        }),
      cancelPairing: (input, requestOptions) =>
        request<ClaraDevicePairingCancelResponse>(
          'DELETE',
          `/v1/devices/pairings/${encodeURIComponent(input.pairingId)}`,
          { options: requestOptions }
        ),
      setAlias: (input, requestOptions) => {
        const { id, alias } = input
        return request<ClaraDeviceAliasResponse>('PATCH', `/v1/devices/${encodeURIComponent(id)}`, {
          body: { alias },
          options: requestOptions,
        })
      },
      revoke: (input, requestOptions) =>
        request<ClaraDeviceMutationResponse>(
          'DELETE',
          `/v1/devices/${encodeURIComponent(input.id)}`,
          { options: requestOptions }
        ),
      revokeAll: (requestOptions) =>
        request<ClaraDevicesRevokeAllResponse>('POST', '/v1/devices/revoke-all', {
          options: requestOptions,
        }),
      purge: (input, requestOptions) =>
        request<ClaraDeviceMutationResponse>(
          'POST',
          `/v1/devices/${encodeURIComponent(input.id)}/purge`,
          { options: requestOptions }
        ),
    },
    activity: {
      threads: (input, requestOptions) =>
        request<ClaraActivityThreadsResponse>('GET', '/v1/activity/threads', {
          query: { space: input?.space, refresh: input?.refresh },
          options: requestOptions,
        }),
      runningTools: (input, requestOptions) =>
        request<ClaraRunningToolsResponse>('GET', '/v1/activity/running-tools', {
          query: {
            spaces: input?.spaces?.length ? input.spaces.join(',') : undefined,
            refresh: input?.refresh,
          },
          options: requestOptions,
        }),
    },
    history: {
      threads: (input, requestOptions) =>
        request<ClaraHistoryThreadsResponse>('GET', '/v1/history/threads', {
          query: {
            status: input?.status,
            space: input?.space,
            project: input?.project,
            harnessID: input?.harnessID,
          },
          options: requestOptions,
        }),
      capture: (input, requestOptions) =>
        request<void>('POST', `/v1/history/threads/${encodeURIComponent(input.threadID)}/capture`, {
          options: requestOptions,
        }),
      settings: (requestOptions) =>
        request<ClaraHubControlsResponse>('GET', '/v1/history/settings', {
          options: requestOptions,
        }),
      updateSettings: (input: ClaraHubHistoryUpdate, requestOptions) =>
        request<ClaraHubControlsResponse>('PATCH', '/v1/history/settings', {
          body: input,
          options: requestOptions,
        }),
      clearThread: (input: { readonly threadID: string }, requestOptions) =>
        request<void>('DELETE', `/v1/history/threads/${encodeURIComponent(input.threadID)}`, {
          options: requestOptions,
        }),
      clear: (requestOptions) =>
        request<{ cleared: number }>('DELETE', '/v1/history', { options: requestOptions }),
    },
    yolo: {
      settings: (requestOptions) =>
        request<ClaraHubYoloSettings>('GET', '/v1/yolo', { options: requestOptions }),
      updateSettings: (input: ClaraHubYoloSettings, requestOptions) =>
        request<ClaraHubYoloSettings>('PATCH', '/v1/yolo', {
          body: input,
          options: requestOptions,
        }),
    },
    snooze: {
      settings: (requestOptions) =>
        request<ClaraHubSnoozeSettings>('GET', '/v1/snooze', { options: requestOptions }),
      updateSettings: (input: ClaraHubSnoozeSettings, requestOptions) =>
        request<ClaraHubSnoozeSettings>('PATCH', '/v1/snooze', {
          body: input,
          options: requestOptions,
        }),
    },
    threadResume: {
      settings: (requestOptions) =>
        request<ClaraHubThreadResumeSettings>('GET', '/v1/thread-resume', {
          options: requestOptions,
        }),
      updateSettings: (input: ClaraHubThreadResumeSettings, requestOptions) =>
        request<ClaraHubThreadResumeSettings>('PATCH', '/v1/thread-resume', {
          body: input,
          options: requestOptions,
        }),
      clientOpened: (requestOptions) =>
        request<void>('POST', '/v1/thread-resume/client-opened', { options: requestOptions }),
    },
    cases: {
      list: (input, requestOptions) =>
        request<ClaraCasesResponse>('GET', '/v1/cases', {
          query: {
            space: input?.space,
            view: input?.view,
            harnessID: input?.harnessID,
            threadID: input?.threadID,
            limit: input?.limit,
          },
          options: requestOptions,
        }),
      create: (input, requestOptions) =>
        request<ClaraCaseDetail>('POST', '/v1/cases', {
          body: input,
          options: requestOptions,
        }),
      get: (input, requestOptions) =>
        request<ClaraCaseDetail>('GET', `/v1/cases/${encodeURIComponent(input.caseID)}`, {
          options: requestOptions,
        }),
      update: (input, requestOptions) => {
        const { caseID, ...body } = input
        return request<ClaraCaseDetail>('PATCH', `/v1/cases/${encodeURIComponent(caseID)}`, {
          body,
          options: requestOptions,
        })
      },
      close: (input, requestOptions) =>
        request<ClaraCaseDetail>('POST', `/v1/cases/${encodeURIComponent(input.caseID)}/close`, {
          options: requestOptions,
        }),
      reopen: (input, requestOptions) =>
        request<ClaraCaseDetail>('POST', `/v1/cases/${encodeURIComponent(input.caseID)}/reopen`, {
          options: requestOptions,
        }),
      remove: (input, requestOptions) =>
        request<void>('DELETE', `/v1/cases/${encodeURIComponent(input.caseID)}`, {
          options: requestOptions,
        }),
      addThreads: (input, requestOptions) => {
        const { caseID, ...body } = input
        return request<ClaraCaseDetail>('POST', `/v1/cases/${encodeURIComponent(caseID)}/threads`, {
          body,
          options: requestOptions,
        })
      },
      removeThread: (input, requestOptions) =>
        request<ClaraCaseDetail>(
          'DELETE',
          `/v1/cases/${encodeURIComponent(input.caseID)}/threads/${encodeURIComponent(
            input.harnessID
          )}/${encodeURIComponent(input.threadID)}`,
          { options: requestOptions }
        ),
      addLog: (input, requestOptions) => {
        const { caseID, ...body } = input
        return request<ClaraCaseDetail>('POST', `/v1/cases/${encodeURIComponent(caseID)}/logs`, {
          body,
          options: requestOptions,
        })
      },
      updateLog: (input, requestOptions) => {
        const { caseID, logID, ...body } = input
        return request<ClaraCaseDetail>(
          'PATCH',
          `/v1/cases/${encodeURIComponent(caseID)}/logs/${encodeURIComponent(logID)}`,
          { body, options: requestOptions }
        )
      },
      removeLog: (input, requestOptions) =>
        request<ClaraCaseDetail>(
          'DELETE',
          `/v1/cases/${encodeURIComponent(input.caseID)}/logs/${encodeURIComponent(input.logID)}`,
          { options: requestOptions }
        ),
      createAgentToken: (input, requestOptions) =>
        request<ClaraCaseAgentToken>('POST', '/v1/cases/agent-tokens', {
          body: input,
          options: requestOptions,
        }),
      revokeAgentToken: (input, requestOptions) =>
        request<void>('DELETE', `/v1/cases/agent-tokens/${encodeURIComponent(input.tokenID)}`, {
          options: requestOptions,
        }),
    },
    harness: {
      list: (requestOptions) =>
        request<ClaraHarnessConnection[]>('GET', '/v1/harnesses', {
          options: requestOptions,
        }),
      manifest: (kind, requestOptions) =>
        request<ClaraAdapterInstallManifestResponse>(
          'GET',
          `/v1/harness/adapters/${encodeURIComponent(kind)}`,
          { options: requestOptions }
        ),
      test: (input, requestOptions) =>
        request<ClaraHarnessTestResult>(
          'POST',
          `/v1/harnesses/${encodeURIComponent(input.id)}/test`,
          { options: requestOptions }
        ),
      update: (input, requestOptions) =>
        request<ClaraHarnessUpdateResult>(
          'POST',
          `/v1/harnesses/${encodeURIComponent(input.id)}/update`,
          { options: requestOptions }
        ),
      runner: (input, requestOptions) =>
        request<ClaraHarnessRunnerStatus>(
          'GET',
          `/v1/harnesses/${encodeURIComponent(input.id)}/runner`,
          { options: requestOptions }
        ),
      runnerAction: (input, requestOptions) =>
        request<ClaraHarnessRunnerStatus>(
          'POST',
          `/v1/harnesses/${encodeURIComponent(input.id)}/runner/${encodeURIComponent(input.action)}`,
          { options: requestOptions }
        ),
      runnerDetails: (input, requestOptions) =>
        request<ClaraHarnessRunnerDetails>(
          'GET',
          `/v1/harnesses/${encodeURIComponent(input.id)}/runner/details`,
          { options: requestOptions }
        ),
      stopRunnerWorkspace: (input, requestOptions) =>
        request<ClaraHarnessRunnerDetails>(
          'POST',
          `/v1/harnesses/${encodeURIComponent(input.id)}/runner/workspaces/stop`,
          {
            body: { workspace: input.workspace } satisfies ClaraHarnessRunnerWorkspaceRequest,
            options: requestOptions,
          }
        ),
      runnerLogs: (input, requestOptions) =>
        request<ClaraRunnerLogsResponse>(
          'GET',
          `/v1/harnesses/${encodeURIComponent(input.id)}/runner/logs`,
          {
            ...(input.tail !== undefined ? { query: { tail: input.tail } } : {}),
            options: requestOptions,
          }
        ),
      setOfflineAlerts: (input, requestOptions) =>
        request<ClaraHarnessMutationResponse>(
          'POST',
          `/v1/harnesses/${encodeURIComponent(input.id)}/offline-alerts`,
          {
            body: { enabled: input.enabled } satisfies ClaraHarnessOfflineAlertsRequest,
            options: requestOptions,
          }
        ),
      forget: (input, requestOptions) =>
        request<ClaraHarnessMutationResponse>(
          'POST',
          `/v1/harnesses/${encodeURIComponent(input.id)}/forget`,
          { options: requestOptions }
        ),
      remove: (input, requestOptions) =>
        request<ClaraHarnessMutationResponse>(
          'DELETE',
          `/v1/harnesses/${encodeURIComponent(input.id)}`,
          { options: requestOptions }
        ),
      pairing: {
        create: (input, requestOptions) =>
          request<ClaraHarnessPairingResponse>('POST', '/v1/harness/pairings', {
            body: input,
            options: requestOptions,
          }),
        cancel: (input, requestOptions) =>
          request<ClaraHarnessPairingCancelResponse>(
            'DELETE',
            `/v1/harness/pairings/${encodeURIComponent(input.id)}`,
            { options: requestOptions }
          ),
      },
    },
    install: {
      info: (input, requestOptions) =>
        request<ClaraInstallInfo>('GET', '/v1/install', {
          ...(input?.refresh ? { query: { refresh: true } } : {}),
          options: requestOptions,
        }),
      targets: (requestOptions) =>
        request<ClaraInstallTargets>('GET', '/v1/install/targets', {
          options: requestOptions,
        }),
      harnesses: (requestOptions) =>
        request<ClaraInstallHarnesses>('GET', '/v1/install/harnesses', {
          options: requestOptions,
        }),
      startJob: (input, requestOptions) =>
        request<ClaraAdapterInstallJob>('POST', '/v1/install/jobs', {
          body: input,
          options: requestOptions,
        }),
      job: (input, requestOptions) =>
        request<ClaraAdapterInstallJob>('GET', `/v1/install/jobs/${encodeURIComponent(input.id)}`, {
          options: requestOptions,
        }),
      cancelJob: (input, requestOptions) =>
        request<ClaraAdapterInstallJobCancelResponse>(
          'DELETE',
          `/v1/install/jobs/${encodeURIComponent(input.id)}`,
          { options: requestOptions }
        ),
    },
    sshLinks: {
      list: (requestOptions) =>
        request<ClaraSshLinkList>('GET', '/v1/ssh-links', { options: requestOptions }),
      get: (input, requestOptions) =>
        request<ClaraSshLinkResponse>('GET', `/v1/ssh-links/${encodeURIComponent(input.id)}`, {
          options: requestOptions,
        }),
      create: (input, requestOptions) =>
        request<ClaraSshLinkResponse>('POST', '/v1/ssh-links', {
          body: input,
          options: requestOptions,
        }),
      update: (input, requestOptions) => {
        const { id, ...body } = input
        return request<ClaraSshLinkResponse>('PATCH', `/v1/ssh-links/${encodeURIComponent(id)}`, {
          body,
          options: requestOptions,
        })
      },
      remove: (input, requestOptions) =>
        request<ClaraSshLinkRemoveResponse>(
          'DELETE',
          `/v1/ssh-links/${encodeURIComponent(input.id)}`,
          { options: requestOptions }
        ),
      open: (input, requestOptions) =>
        request<ClaraSshLinkResponse>(
          'POST',
          `/v1/ssh-links/${encodeURIComponent(input.id)}/open`,
          { options: requestOptions }
        ),
      close: (input, requestOptions) =>
        request<ClaraSshLinkResponse>(
          'POST',
          `/v1/ssh-links/${encodeURIComponent(input.id)}/close`,
          { options: requestOptions }
        ),
      refresh: (input, requestOptions) =>
        request<ClaraSshLinkResponse>(
          'POST',
          `/v1/ssh-links/${encodeURIComponent(input.id)}/refresh`,
          { options: requestOptions }
        ),
      startAdapter: (input, requestOptions) =>
        request<ClaraSshLinkResponse>(
          'POST',
          `/v1/ssh-links/${encodeURIComponent(input.id)}/adapters/${encodeURIComponent(input.harnessId)}/start`,
          { options: requestOptions }
        ),
      stopAdapter: (input, requestOptions) =>
        request<ClaraSshLinkResponse>(
          'POST',
          `/v1/ssh-links/${encodeURIComponent(input.id)}/adapters/${encodeURIComponent(input.harnessId)}/stop`,
          { options: requestOptions }
        ),
      logs: (input, requestOptions) => {
        const { id, ...query } = input
        return request<ClaraSshLinkLogsResponse>(
          'GET',
          `/v1/ssh-links/${encodeURIComponent(id)}/logs`,
          {
            ...(Object.keys(query).length > 0 ? { query } : {}),
            options: requestOptions,
          }
        )
      },
    },
    orchestration: {
      get: (requestOptions) =>
        request<ClaraOrchestrationResponse>('GET', '/v1/orchestration', {
          options: requestOptions,
        }),
      update: (input, requestOptions) =>
        request<ClaraOrchestrationResponse>('PUT', '/v1/orchestration', {
          body: input,
          options: requestOptions,
        }),
    },
    services: {
      list: (requestOptions) =>
        request<ClaraServicesResponse>('GET', '/v1/services', {
          options: requestOptions,
        }),
      action: (input, requestOptions) =>
        request<ClaraServicesResponse>(
          'POST',
          `/v1/services/${encodeURIComponent(input.name)}/${encodeURIComponent(input.action)}`,
          { options: requestOptions }
        ),
      logs: (input, requestOptions) =>
        request<ClaraServiceLogsResponse>(
          'GET',
          `/v1/services/${encodeURIComponent(input.name)}/logs`,
          {
            ...(input.tail !== undefined ? { query: { tail: input.tail } } : {}),
            options: requestOptions,
          }
        ),
    },
    adapters: {
      action: (input, requestOptions) =>
        request<ClaraHostAdapterActionResponse>(
          'POST',
          `/v1/adapters/${encodeURIComponent(input.kind)}/${encodeURIComponent(input.action)}`,
          { options: requestOptions }
        ),
    },
    interfaces: {
      list: (requestOptions) =>
        request<ClaraInterfacesResponse>('GET', '/v1/interfaces', {
          options: requestOptions,
        }),
      mutate: (input, requestOptions) => {
        const { kind, action, ...body } = input
        return request<ClaraInterfaceMutationResponse>(
          'POST',
          `/v1/interfaces/${encodeURIComponent(kind)}/${encodeURIComponent(action)}`,
          {
            ...(Object.keys(body).length > 0 ? { body } : {}),
            options: requestOptions,
          }
        )
      },
    },
    runners: {
      status: (input, requestOptions) =>
        request<ClaraRunnerReport>('GET', '/v1/runners', {
          ...(input?.workspace ? { query: { workspace: input.workspace } } : {}),
          options: requestOptions,
        }),
      action: (input, requestOptions) => {
        const { action: runnerAction, ...body } = input
        return request<ClaraRunnerReport>(
          'POST',
          `/v1/runners/${encodeURIComponent(runnerAction)}`,
          {
            ...(Object.keys(body).length > 0 ? { body } : {}),
            options: requestOptions,
          }
        )
      },
      logs: (input, requestOptions) =>
        request<ClaraRunnerLogsResponse>('GET', '/v1/runners/logs', {
          ...(input?.tail !== undefined ? { query: { tail: input.tail } } : {}),
          options: requestOptions,
        }),
    },
    routing: {
      get: (input, requestOptions) =>
        request<ClaraRoutingDefaults>('GET', '/v1/routing', {
          query: { workspace: input?.workspace },
          options: requestOptions,
        }),
      update: (input: ClaraRoutingUpdate, requestOptions) =>
        request<ClaraRoutingDefaults>('PUT', '/v1/routing', {
          body: input,
          options: requestOptions,
        }),
      catalog: (input, requestOptions) =>
        request<ClaraRoutingCatalog>('GET', '/v1/routing/catalog', {
          query: { adapterId: input.adapterId },
          options: requestOptions,
        }),
    },
    registry: {
      sources: (input, requestOptions) =>
        request<ClaraRegistrySources>('GET', '/v1/registry-sources', {
          query: { refresh: input?.refresh },
          options: requestOptions,
        }),
      source: (input, requestOptions) =>
        request<ClaraRegistrySourceResponse>(
          'GET',
          `/v1/registry-sources/${encodeURIComponent(input.id)}`,
          { options: requestOptions }
        ),
      add: (input: ClaraRegistrySourceCreate, requestOptions) =>
        request<ClaraRegistrySources>('POST', '/v1/registry-sources', {
          body: input,
          options: requestOptions,
        }),
      update: (input: { id: string } & ClaraRegistrySourceUpdate, requestOptions) => {
        const { id, ...body } = input
        return request<ClaraRegistrySources>(
          'PATCH',
          `/v1/registry-sources/${encodeURIComponent(id)}`,
          { body, options: requestOptions }
        )
      },
      remove: (input, requestOptions) =>
        request<ClaraRegistrySources>(
          'DELETE',
          `/v1/registry-sources/${encodeURIComponent(input.id)}`,
          { options: requestOptions }
        ),
      check: (input, requestOptions) =>
        request<ClaraRegistrySourceResponse>(
          'POST',
          `/v1/registry-sources/${encodeURIComponent(input.id)}/check`,
          { options: requestOptions }
        ),
      catalog: (input, requestOptions) =>
        request<ClaraRegistryCatalog>('GET', '/v1/registry/catalog', {
          query: { refresh: input?.refresh },
          options: requestOptions,
        }),
    },
    theme: {
      catalog: (requestOptions) =>
        request<ClaraThemeCatalog>('GET', '/v1/themes', { options: requestOptions }),
      file: (input, requestOptions) =>
        request<ClaraThemeFile>('GET', themeFilePath(input), { options: requestOptions }),
    },
    lab: {
      service: (requestOptions) =>
        request<LabServiceStatus>('GET', '/v1/lab/service', { options: requestOptions }),
      startService: (requestOptions) =>
        request<LabServiceStatus>('POST', '/v1/lab/service/start', {
          options: requestOptions,
        }),
      restartService: (requestOptions) =>
        request<LabServiceStatus>('POST', '/v1/lab/service/restart', {
          options: requestOptions,
        }),
    },
    space: {
      list: (input, requestOptions) =>
        request<ClaraSpace[]>('GET', '/v1/spaces', {
          query: { archived: input?.archived },
          options: requestOptions,
        }),
      get: (input, requestOptions) =>
        request<ClaraSpace>('GET', `/v1/spaces/${encodeURIComponent(input.spaceID)}`, {
          options: requestOptions,
        }),
      create: (input, requestOptions) =>
        request<ClaraSpace>('POST', '/v1/spaces', {
          body: input,
          options: requestOptions,
        }),
      update: (input, requestOptions) => {
        const { spaceID, ...body } = input
        return request<ClaraSpace>('PATCH', `/v1/spaces/${encodeURIComponent(spaceID)}`, {
          body,
          options: requestOptions,
        })
      },
      archive: (input, requestOptions) =>
        request<ClaraSpaceArchiveResult>(
          'POST',
          `/v1/spaces/${encodeURIComponent(input.spaceID)}/archive`,
          { options: requestOptions }
        ),
      unarchive: (input, requestOptions) =>
        request<ClaraSpaceArchiveResult>(
          'POST',
          `/v1/spaces/${encodeURIComponent(input.spaceID)}/unarchive`,
          { options: requestOptions }
        ),
      remove: (input, requestOptions) =>
        request<ClaraSpaceDeleteResult>(
          'DELETE',
          `/v1/spaces/${encodeURIComponent(input.spaceID)}`,
          {
            query: { mode: input.mode },
            options: requestOptions,
          }
        ),
      sync: (input, requestOptions) =>
        request<ClaraSpace>('POST', `/v1/spaces/${encodeURIComponent(input.spaceID)}/sync`, {
          options: requestOptions,
        }),
      available: (input, requestOptions) =>
        request<ClaraAvailableProject[]>(
          'GET',
          `/v1/spaces/${encodeURIComponent(input.spaceID)}/projects/available`,
          {
            query: { harnessID: input?.harnessID },
            options: requestOptions,
          }
        ),
      device: {
        add: ({ spaceID, hostID }, requestOptions) =>
          request<ClaraSpace>('POST', `/v1/spaces/${encodeURIComponent(spaceID)}/devices`, {
            body: { hostID },
            options: requestOptions,
          }),
        remove: ({ spaceID, hostID }, requestOptions) =>
          request<ClaraSpace>(
            'DELETE',
            `/v1/spaces/${encodeURIComponent(spaceID)}/devices/${encodeURIComponent(hostID)}`,
            { options: requestOptions }
          ),
      },
      project: {
        merge: ({ spaceID, projectID, from }, requestOptions) =>
          request<ClaraSpace>(
            'POST',
            `/v1/spaces/${encodeURIComponent(spaceID)}/projects/${encodeURIComponent(projectID)}/merge`,
            { body: { from }, options: requestOptions }
          ),
        move: ({ spaceID, projectID, targetSpaceID }, requestOptions) =>
          request<ClaraProjectMoveResult>(
            'POST',
            `/v1/spaces/${encodeURIComponent(spaceID)}/projects/${encodeURIComponent(projectID)}/move`,
            { body: { spaceID: targetSpaceID }, options: requestOptions }
          ),
        relink: ({ spaceID, projectID, ...body }, requestOptions) =>
          request<ClaraSpace>(
            'POST',
            `/v1/spaces/${encodeURIComponent(spaceID)}/projects/${encodeURIComponent(projectID)}/relink`,
            { body, options: requestOptions }
          ),
        removeDevice: ({ spaceID, projectID, hostID }, requestOptions) =>
          request<ClaraSpace>(
            'DELETE',
            `/v1/spaces/${encodeURIComponent(spaceID)}/projects/${encodeURIComponent(projectID)}/devices/${encodeURIComponent(hostID)}`,
            { options: requestOptions }
          ),
        add: (input, requestOptions) => {
          const { spaceID, ...body } = input
          return request<ClaraSpace>('POST', `/v1/spaces/${encodeURIComponent(spaceID)}/projects`, {
            body,
            options: requestOptions,
          })
        },
        update: (input, requestOptions) => {
          const { spaceID, projectID, ...body } = input
          return request<ClaraProject>(
            'PATCH',
            `/v1/spaces/${encodeURIComponent(spaceID)}/projects/${encodeURIComponent(projectID)}`,
            { body, options: requestOptions }
          )
        },
        remove: (input, requestOptions) =>
          request<ClaraProjectDeleteResult>(
            'DELETE',
            `/v1/spaces/${encodeURIComponent(input.spaceID)}/projects/${encodeURIComponent(input.projectID)}`,
            { query: { mode: input.mode }, options: requestOptions }
          ),
        removeLocation: (input, requestOptions) =>
          request<void>(
            'DELETE',
            `/v1/spaces/${encodeURIComponent(input.spaceID)}/projects/${encodeURIComponent(input.projectID)}/locations/${encodeURIComponent(input.locationID)}`,
            { options: requestOptions }
          ),
        location: {
          update: (input, requestOptions) => {
            const { spaceID, projectID, locationID, ...body } = input
            return request<ClaraProject>(
              'PATCH',
              `/v1/spaces/${encodeURIComponent(spaceID)}/projects/${encodeURIComponent(projectID)}/locations/${encodeURIComponent(locationID)}`,
              { body, options: requestOptions }
            )
          },
        },
      },
    },
    location: {
      get: (input, requestOptions) =>
        request<ClaraLocation>('GET', '/v1/locations', {
          query: { directory: input?.location?.directory, harnessID: input?.harnessID },
          options: requestOptions,
        }),
    },
    thread: {
      monitor: (input?: ClaraThreadMonitorQuery, requestOptions?: RequestOptions) =>
        request<ClaraThreadMonitorResponse>('GET', '/v1/threads/monitor', {
          query: {
            harnessID: input?.harnessID,
            running: input?.running,
            archived: input?.archived,
            q: input?.q,
            limit: input?.limit,
          },
          options: requestOptions,
        }),
      list: (input, requestOptions) =>
        request<ClaraThreadsResponse>('GET', '/v1/threads', {
          query: {
            limit: input?.limit,
            order: input?.order,
            search: input?.search,
            parentID: input?.parentID,
            archived: input?.archived,
            directory: input?.directory,
            space: input?.space,
            project: input?.project,
            harnessID: input?.harnessID,
            subpath: input?.subpath,
            cursor: input?.cursor,
          },
          options: requestOptions,
        }),
      get: (input, requestOptions) =>
        request<ClaraThread>('GET', `/v1/threads/${encodeURIComponent(input.threadID)}`, {
          options: requestOptions,
        }),
      create: (input, requestOptions) =>
        request<ClaraThread>('POST', '/v1/threads', {
          body: input ?? {},
          options: requestOptions,
        }),
      update: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<void>('PATCH', `/v1/threads/${encodeURIComponent(threadID)}`, {
          body,
          options: requestOptions,
        })
      },
      archiveMany: (input, requestOptions) =>
        request<ClaraThreadArchiveResponse>('POST', '/v1/threads/archive', {
          body: input,
          options: requestOptions,
        }),
      remove: (input, requestOptions) =>
        request<void>('DELETE', `/v1/threads/${encodeURIComponent(input.threadID)}`, {
          options: requestOptions,
        }),
      fork: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<ClaraThread>('POST', `/v1/threads/${encodeURIComponent(threadID)}/fork`, {
          body,
          options: requestOptions,
        })
      },
      move: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<void>('POST', `/v1/threads/${encodeURIComponent(threadID)}/move`, {
          body,
          options: requestOptions,
        })
      },
      view: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<void>('POST', `/v1/threads/${encodeURIComponent(threadID)}/view`, {
          body,
          options: requestOptions,
        })
      },
      prompt: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<ClaraThreadInboxUser>(
          'POST',
          `/v1/threads/${encodeURIComponent(threadID)}/prompt`,
          { body, options: requestOptions }
        )
      },
      synthetic: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<ClaraThreadInboxSynthetic>(
          'POST',
          `/v1/threads/${encodeURIComponent(threadID)}/synthetic`,
          { body, options: requestOptions }
        )
      },
      command: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<void>('POST', `/v1/threads/${encodeURIComponent(threadID)}/command`, {
          body,
          options: requestOptions,
        })
      },
      interrupt: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<ClaraThreadInterruptResponse>(
          'POST',
          `/v1/threads/${encodeURIComponent(threadID)}/interrupt`,
          { body, options: requestOptions }
        )
      },
      retract: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<ClaraThreadRetractResult>(
          'POST',
          `/v1/threads/${encodeURIComponent(threadID)}/retract`,
          { body, options: requestOptions }
        )
      },
      unretract: (input, requestOptions) =>
        request<void>('DELETE', `/v1/threads/${encodeURIComponent(input.threadID)}/retract`, {
          options: requestOptions,
        }),
      commitRetract: (input, requestOptions) =>
        request<void>('POST', `/v1/threads/${encodeURIComponent(input.threadID)}/retract/commit`, {
          options: requestOptions,
        }),
      compact: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<ClaraThreadInboxCompaction>(
          'POST',
          `/v1/threads/${encodeURIComponent(threadID)}/compact`,
          { body, options: requestOptions }
        )
      },
      switchAgent: (input, requestOptions) => {
        const { threadID, agent } = input
        return request<void>('POST', `/v1/threads/${encodeURIComponent(threadID)}/agent`, {
          body: { agent },
          options: requestOptions,
        })
      },
      modes: (input, requestOptions) =>
        request<ClaraThreadModes>(
          'GET',
          `/v1/threads/${encodeURIComponent(input.threadID)}/modes`,
          { options: requestOptions }
        ),
      switchMode: (input, requestOptions) => {
        const { threadID, ...body } = input
        return request<ClaraThreadMode>(
          'POST',
          `/v1/threads/${encodeURIComponent(threadID)}/mode`,
          { body, options: requestOptions }
        )
      },
      switchModel: (input, requestOptions) => {
        const { threadID, model } = input
        return request<void>('POST', `/v1/threads/${encodeURIComponent(threadID)}/model`, {
          body: { model },
          options: requestOptions,
        })
      },
      context: (input, requestOptions) =>
        request<ClaraThreadMessage[]>(
          'GET',
          `/v1/threads/${encodeURIComponent(input.threadID)}/context`,
          { options: requestOptions }
        ),
      active: (input, requestOptions) =>
        request<ClaraThreadActiveOutput>('GET', '/v1/threads/active', {
          query: { harnessID: input?.harnessID },
          options: requestOptions,
        }),
      closing: (requestOptions) =>
        request<ClaraClosingWork>('GET', '/v1/threads/closing', {
          options: requestOptions,
        }),
      stopClosing: (input, requestOptions) =>
        request<ClaraClosingWork>('POST', '/v1/threads/closing/stop', {
          body: input,
          options: requestOptions,
        }),
      waiting: (input, requestOptions) =>
        request<ClaraThreadWaitingOutput>('GET', '/v1/threads/waiting', {
          query: { refresh: input?.refresh },
          options: requestOptions,
        }),
      signals: (input, requestOptions) =>
        request<ClaraThreadSignalsResponse>('GET', '/v1/threads/signals', {
          query: {
            threads: input.threads
              .map((thread) => `${thread.threadID}@${thread.updated}`)
              .join(','),
          },
          options: requestOptions,
        }),
      notes: {
        get: (input, requestOptions) =>
          request<ClaraThreadNotes>(
            'GET',
            `/v1/threads/${encodeURIComponent(input.threadID)}/notes`,
            { options: requestOptions }
          ),
        update: (input, requestOptions) => {
          const { threadID, ...body } = input
          return request<ClaraThreadNotes>(
            'PUT',
            `/v1/threads/${encodeURIComponent(threadID)}/notes`,
            { body, options: requestOptions }
          )
        },
      },
      artifacts: {
        list: (input, requestOptions) =>
          request<ClaraArtifactListOutput>(
            'GET',
            `/v1/threads/${encodeURIComponent(input.threadID)}/artifacts`,
            { options: requestOptions }
          ),
        read: (input, requestOptions) =>
          request<ClaraArtifactReadOutput>(
            'GET',
            `/v1/threads/${encodeURIComponent(input.threadID)}/artifacts/${encodeURIComponent(input.artifactID)}`,
            { query: { raw: input.raw }, options: requestOptions }
          ),
      },
      stars: {
        get: (input, requestOptions) =>
          request<ClaraThreadStars>(
            'GET',
            `/v1/threads/${encodeURIComponent(input.threadID)}/stars`,
            { options: requestOptions }
          ),
        add: (input, requestOptions) =>
          request<ClaraThreadStars>('PUT', threadStarPath(input), { options: requestOptions }),
        remove: (input, requestOptions) =>
          request<ClaraThreadStars>('DELETE', threadStarPath(input), { options: requestOptions }),
      },
      form: {
        list: (input, requestOptions) =>
          request<ClaraForm[]>('GET', `/v1/threads/${encodeURIComponent(input.threadID)}/forms`, {
            options: requestOptions,
          }),
        reply: (input, requestOptions) => {
          const { threadID, formID, answer } = input
          return request<void>(
            'POST',
            `/v1/threads/${encodeURIComponent(threadID)}/forms/${encodeURIComponent(formID)}/reply`,
            { body: { answer }, options: requestOptions }
          )
        },
        cancel: (input, requestOptions) => {
          const { threadID, formID, message } = input
          return request<void>(
            'DELETE',
            `/v1/threads/${encodeURIComponent(threadID)}/forms/${encodeURIComponent(formID)}`,
            { body: { message }, options: requestOptions }
          )
        },
      },
      inbox: {
        list: (input, requestOptions) =>
          request<ClaraThreadInboxInfo[]>(
            'GET',
            `/v1/threads/${encodeURIComponent(input.threadID)}/inbox`,
            { options: requestOptions }
          ),
        cancel: (input, requestOptions) =>
          request<void>(
            'DELETE',
            `/v1/threads/${encodeURIComponent(input.threadID)}/inbox/${encodeURIComponent(input.inboxID)}`,
            { options: requestOptions }
          ),
      },
    },
    message: {
      list: (input, requestOptions) => {
        const { threadID, ...query } = input
        return request<ClaraThreadMessagesResponse>(
          'GET',
          `/v1/threads/${encodeURIComponent(threadID)}/messages`,
          {
            query: {
              order: query.order,
              limit: query.limit,
              cursor: query.cursor,
              type: query.type,
              view: query.view,
              includeSuperseded: query.includeSuperseded,
            },
            options: requestOptions,
          }
        )
      },
    },
    permission: {
      request: {
        list: (input, requestOptions) =>
          request<ClaraPermissionRequestListOutput>('GET', '/v1/permissions', {
            query: { directory: input?.location?.directory, harnessID: input?.harnessID },
            options: requestOptions,
          }),
      },
      reply: (input, requestOptions) => {
        const { threadID, requestID, decision, message } = input
        return request<void>(
          'POST',
          `/v1/threads/${encodeURIComponent(threadID)}/permissions/${encodeURIComponent(requestID)}/reply`,
          { body: { decision, message }, options: requestOptions }
        )
      },
    },
    agent: {
      list: (input, requestOptions) =>
        request<ClaraAgentListOutput>('GET', '/v1/agents', {
          query: { harnessID: input.harnessID },
          options: requestOptions,
        }),
    },
    model: {
      list: (input, requestOptions) =>
        request<ClaraModelListOutput>('GET', '/v1/models', {
          query: { harnessID: input.harnessID },
          options: requestOptions,
        }),
    },
    modelFavorites: {
      get: (requestOptions) =>
        request<ClaraModelFavorites>('GET', '/v1/model-favorites', {
          options: requestOptions,
        }),
      update: (input, requestOptions) =>
        request<ClaraModelFavorites>('PATCH', '/v1/model-favorites', {
          body: input,
          options: requestOptions,
        }),
    },
    provider: {
      list: (input, requestOptions) =>
        request<ClaraProviderListOutput>('GET', '/v1/providers', {
          query: { harnessID: input.harnessID },
          options: requestOptions,
        }),
    },
    command: {
      list: (input, requestOptions) =>
        request<ClaraCommandListOutput>('GET', '/v1/commands', {
          query: { harnessID: input.harnessID },
          options: requestOptions,
        }),
    },
    skill: {
      list: (input, requestOptions) =>
        request<ClaraSkillListOutput>('GET', '/v1/skills', {
          query: { directory: input?.location?.directory, harnessID: input?.harnessID },
          options: requestOptions,
        }),
    },
    reference: {
      list: (input, requestOptions) =>
        request<ClaraReferenceListOutput>('GET', '/v1/references', {
          query: { directory: input?.location?.directory, harnessID: input?.harnessID },
          options: requestOptions,
        }),
    },
    usage: {
      get: (input, requestOptions) =>
        request<ClaraPlanUsageOutput>('GET', '/v1/usage', {
          query: { directory: input?.location?.directory, harnessID: input?.harnessID },
          options: requestOptions,
        }),
      listReminders: (input, requestOptions) =>
        request<ClaraUsageReminderListOutput>('GET', '/v1/usage/reminders', {
          query: { harnessID: input.harnessID },
          options: requestOptions,
        }),
      createReminder: (input: ClaraUsageReminderCreate, requestOptions) =>
        request<ClaraUsageReminderOutput>('PUT', '/v1/usage/reminders', {
          body: input,
          options: requestOptions,
        }),
      cancelReminder: (id, requestOptions) =>
        request<ClaraUsageReminderCancelOutput>(
          'DELETE',
          `/v1/usage/reminders/${encodeURIComponent(id)}`,
          { options: requestOptions }
        ),
    },
    directory: {
      list: (input, requestOptions) =>
        request<ClaraDirectoryListOutput>('GET', '/v1/directories', {
          query: { harnessID: input.harnessID, path: input.path },
          options: requestOptions,
        }),
      create: (input, requestOptions) =>
        request<ClaraDirectory>('POST', '/v1/directories', {
          body: input,
          options: requestOptions,
        }),
    },
    file: {
      find: (input, requestOptions) =>
        request<ClaraFileFindOutput>('GET', '/v1/files/find', {
          query: {
            directory: input.location?.directory,
            harnessID: input.harnessID,
            query: input.query,
            type: input.type,
            limit: input.limit,
          },
          options: requestOptions,
        }),
      list: (input, requestOptions) =>
        request<ClaraFileListOutput>('GET', '/v1/files/list', {
          query: {
            directory: input?.location?.directory,
            harnessID: input?.harnessID,
            path: input?.path,
          },
          options: requestOptions,
        }),
      read: (input, requestOptions) =>
        request<ClaraFileReadOutput>('GET', '/v1/files/read', {
          query: {
            directory: input.location?.directory,
            harnessID: input.harnessID,
            path: input.path,
          },
          options: requestOptions,
        }),
    },
    vcs: {
      get: (input, requestOptions) =>
        request<ClaraVcsGetOutput>('GET', '/v1/vcs', {
          query: { directory: input?.location?.directory, harnessID: input?.harnessID },
          options: requestOptions,
        }),
      base: (input, requestOptions) =>
        request<ClaraVcsBaseOutput>('GET', '/v1/vcs/base', {
          query: { directory: input?.location?.directory, harnessID: input?.harnessID },
          options: requestOptions,
        }),
      status: (input, requestOptions) =>
        request<ClaraVcsStatusOutput>('GET', '/v1/vcs/status', {
          query: { directory: input?.location?.directory, harnessID: input?.harnessID },
          options: requestOptions,
        }),
      summary: (input, requestOptions) =>
        request<ClaraVcsSummaryOutput>('GET', '/v1/vcs/summary', {
          query: { directory: input?.location?.directory, harnessID: input?.harnessID },
          options: requestOptions,
        }),
      diff: (input, requestOptions) =>
        request<ClaraVcsDiffOutput>('GET', '/v1/vcs/diff', {
          query: {
            directory: input.location?.directory,
            harnessID: input.harnessID,
            mode: input.mode,
            base: input.base,
            context: input.context,
          },
          options: requestOptions,
        }),
    },
    git: {
      log: (input, requestOptions) =>
        request<GitCommit[]>('GET', '/v1/git/log', {
          query: {
            directory: input.directory,
            harnessID: input.harnessID,
            base: input.base,
          },
          options: requestOptions,
        }),
    },
    event: {
      subscribe: (requestOptions) => subscribeEvents(fetch, baseUrl, requestOptions),
    },
    voice: {
      capabilities: (requestOptions) =>
        request<VoiceCapabilities>('GET', '/v1/voice/capabilities', {
          options: requestOptions,
        }),
      speech: (input: VoiceSpeechRequest, requestOptions) =>
        streamVoiceSpeech(fetch, baseUrl, defaultHeaders, input, requestOptions),
      stop: (input, requestOptions) =>
        request<VoiceSpeechStopResponse>(
          'POST',
          `/v1/voice/speech/${encodeURIComponent(input.utteranceId)}/stop`,
          { options: requestOptions }
        ),
    },
  }
}

/**
 * The hub serves a theme file under the registry coordinates and its relative
 * manifest path, so nested file segments stay recognizable but encoded.
 */
function threadStarPath(input: ClaraThreadStarInput): string {
  return `/v1/threads/${encodeURIComponent(input.threadID)}/stars/${encodeURIComponent(input.messageID)}`
}

function themeFilePath(input: ClaraThemeFileInput): string {
  const segments = [
    input.registryId,
    input.provider,
    input.product,
    input.version,
    ...input.file.split('/'),
  ]
  return `/v1/themes/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`
}
