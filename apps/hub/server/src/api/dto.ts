import { z } from 'zod'
import {
  claraAgentListOutputSchema,
  claraArtifactListOutputSchema,
  claraArtifactReadOutputSchema,
  claraCommandListOutputSchema,
  claraDirectoryListOutputSchema,
  claraDirectorySchema,
  claraFileFindOutputSchema,
  claraFileListOutputSchema,
  claraFileReadOutputSchema,
  claraFormSchema,
  claraHarnessProjectSchema,
  claraLocationSchema,
  claraModelListOutputSchema,
  claraPermissionRequestListOutputSchema,
  claraPlanUsageOutputSchema,
  claraProviderListOutputSchema,
  claraReferenceListOutputSchema,
  claraServerInfoSchema,
  claraThreadActiveOutputSchema,
  claraThreadBackgroundResponseSchema,
  claraThreadInboxCompactionSchema,
  claraThreadInboxInfoSchema,
  claraThreadInboxSyntheticSchema,
  claraThreadInboxUserSchema,
  claraThreadInterruptResponseSchema,
  claraThreadMessageSchema,
  claraThreadMessagesResponseSchema,
  claraThreadModeSchema,
  claraThreadModesSchema,
  claraThreadRetractResultSchema,
  claraThreadSchema,
  claraThreadsResponseSchema,
  claraSkillListOutputSchema,
  claraVcsBaseOutputSchema,
  claraVcsDiffOutputSchema,
  claraVcsGetOutputSchema,
  claraVcsStatusOutputSchema,
  claraVcsSummaryOutputSchema,
} from '@clara/api-contract'
import {
  normalizeHarnessLocation,
  normalizeHarnessThread,
  normalizeHarnessThreadsResponse,
} from '../harness/payload-compat.ts'
import { ApiRequestError, type ApiDependencies } from './context.ts'
import { forwardResultTo, type ForwardRequest } from './harness.ts'

function parser<T>(schema: z.ZodType<T>, label: string, normalize?: (value: unknown) => unknown) {
  return (value: unknown): T => {
    const result = schema.safeParse(normalize ? normalize(value) : value)
    if (!result.success) {
      throw new ApiRequestError(
        502,
        'upstream_invalid',
        `The harness returned an invalid ${label}`,
        result.error.issues
      )
    }
    return result.data
  }
}

export const parseHarnessProjects = parser(
  z.array(claraHarnessProjectSchema),
  'harness project list'
)
export const parseClaraThread = parser(claraThreadSchema, 'thread', normalizeHarnessThread)
export const parseClaraThreads = parser(
  claraThreadsResponseSchema,
  'thread list',
  normalizeHarnessThreadsResponse
)
export const parseClaraThreadMode = parser(claraThreadModeSchema, 'thread mode')
export const parseClaraThreadModes = parser(claraThreadModesSchema, 'thread modes')
export const parseClaraThreadMessages = parser(z.array(claraThreadMessageSchema), 'message list')
export const parseClaraThreadMessagesResponse = parser(
  claraThreadMessagesResponseSchema,
  'message page'
)
export const parseClaraThreadActive = parser(claraThreadActiveOutputSchema, 'active thread map')
export const parseClaraThreadBackground = parser(
  claraThreadBackgroundResponseSchema,
  'background work list'
)
export const parseClaraThreadInboxUser = parser(claraThreadInboxUserSchema, 'queued prompt')
export const parseClaraThreadInboxSynthetic = parser(
  claraThreadInboxSyntheticSchema,
  'queued synthetic prompt'
)
export const parseClaraThreadInboxCompaction = parser(
  claraThreadInboxCompactionSchema,
  'queued compaction'
)
export const parseClaraThreadInbox = parser(z.array(claraThreadInboxInfoSchema), 'thread inbox')
export const parseClaraThreadInterrupt = parser(
  claraThreadInterruptResponseSchema,
  'interrupt result'
)
export const parseClaraThreadRetract = parser(claraThreadRetractResultSchema, 'retract result')
export const parseClaraForms = parser(z.array(claraFormSchema), 'form list')
export const parseClaraPermissionRequests = parser(
  claraPermissionRequestListOutputSchema,
  'permission requests'
)
export const parseClaraAgentList = parser(claraAgentListOutputSchema, 'agent list')
export const parseClaraModelList = parser(claraModelListOutputSchema, 'model list')
export const parseClaraProviderList = parser(claraProviderListOutputSchema, 'provider list')
export const parseClaraCommandList = parser(claraCommandListOutputSchema, 'command list')
export const parseClaraSkillList = parser(claraSkillListOutputSchema, 'skill list')
export const parseClaraReferenceList = parser(claraReferenceListOutputSchema, 'reference list')
export const parseClaraPlanUsage = parser(claraPlanUsageOutputSchema, 'plan usage')
export const parseClaraDirectoryList = parser(claraDirectoryListOutputSchema, 'directory list')
export const parseClaraDirectory = parser(claraDirectorySchema, 'directory')
export const parseClaraFiles = parser(claraFileFindOutputSchema, 'file matches')
export const parseClaraFileList = parser(claraFileListOutputSchema, 'file list')
export const parseClaraFileRead = parser(claraFileReadOutputSchema, 'file contents')
export const parseClaraArtifactList = parser(claraArtifactListOutputSchema, 'artifact list')
export const parseClaraArtifactRead = parser(claraArtifactReadOutputSchema, 'artifact contents')
export const parseClaraLocation = parser(claraLocationSchema, 'location', normalizeHarnessLocation)
export const parseClaraServerInfo = parser(claraServerInfoSchema, 'server information')
export const parseClaraVcs = parser(claraVcsGetOutputSchema, 'VCS information')
export const parseClaraVcsBase = parser(claraVcsBaseOutputSchema, 'VCS base')
export const parseClaraVcsStatus = parser(claraVcsStatusOutputSchema, 'VCS status')
export const parseClaraVcsSummary = parser(claraVcsSummaryOutputSchema, 'VCS summary')
export const parseClaraVcsDiff = parser(claraVcsDiffOutputSchema, 'VCS diff')

/**
 * Forward a request to one harness, then validate and return the Clara DTO.
 * A schema failure becomes the same `upstream_invalid` error the hub already
 * uses for malformed upstream JSON.
 */
export async function forwardDtoTo<T>(
  deps: ApiDependencies,
  harnessID: string,
  request: ForwardRequest,
  signal: AbortSignal,
  parse: (value: unknown) => T,
  unwrapData = false
): Promise<T> {
  const value = await forwardResultTo<unknown>(deps, harnessID, request, signal, unwrapData)
  return parse(value)
}
