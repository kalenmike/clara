import type { QueryClient } from '@tanstack/react-query'
import type { ClaraThread, ClaraSpace } from '@clara/api-contract'
import { toast } from 'sonner'

import { describeConnectionError, type ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'

type LocationNotFoundError = {
  readonly _tag: 'LocationNotFoundError'
  readonly location: { readonly directory: string }
  readonly message: string
}

/** The server uses this error when a thread's directory no longer exists. */
export function isMissingDirectoryError(error: unknown): error is LocationNotFoundError {
  return (
    typeof error === 'object' &&
    error !== null &&
    '_tag' in error &&
    (error as { _tag?: unknown })._tag === 'LocationNotFoundError'
  )
}

/** A missing directory that has already been reported to the person. */
export class LocationRecoveryError extends Error {
  readonly reason: unknown

  constructor(message: string, reason: unknown) {
    super(message)
    this.name = 'LocationRecoveryError'
    this.reason = reason
  }
}

export function isLocationRecoveryError(error: unknown): error is LocationRecoveryError {
  return error instanceof LocationRecoveryError
}

type RecoveryContext = {
  client: ClaraClient
  queryClient: QueryClient
  threadID: string
}

/**
 * Run a message-sending request, and if its thread directory was deleted,
 * move the thread back to the project's canonical location and retry once.
 *
 * The retry reuses the same call so prompts, drafts, commands, and synthetic
 * input all recover without each caller duplicating the flow.
 */
export async function withLocationRecovery<T>(
  context: RecoveryContext,
  send: () => Promise<T>
): Promise<T> {
  try {
    return await send()
  } catch (error) {
    if (!isMissingDirectoryError(error)) throw error
    return recoverMissingLocation(context, error, send)
  }
}

async function recoverMissingLocation<T>(
  { client, queryClient, threadID }: RecoveryContext,
  error: LocationNotFoundError,
  retry: () => Promise<T>
): Promise<T> {
  const toastID = `missing-location:${threadID}`
  try {
    const baseDirectory = await resolveBaseDirectory(client, queryClient, threadID)
    if (!baseDirectory || baseDirectory === error.location.directory) {
      toast.error('Location folder is missing', {
        id: toastID,
        description: 'Clara could not find the project location to move this thread back to.',
      })
      throw new LocationRecoveryError('Could not resolve the project location', error)
    }

    toast.info('Location folder is missing', {
      id: toastID,
      description: "Moving this thread back to the project's main location and retrying.",
    })

    await client.thread.move({ threadID, directory: baseDirectory })
    void queryClient.invalidateQueries({ queryKey: ['threads'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
    void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.messages(threadID) })

    const result = await retry()
    toast.success('Location folder was reset', {
      id: toastID,
      description: 'Moved back to the project’s main location and retried.',
    })
    return result
  } catch (cause) {
    if (isLocationRecoveryError(cause)) throw cause
    toast.error('Could not reset the location folder', {
      id: toastID,
      description: describeConnectionError(cause),
    })
    throw new LocationRecoveryError('Could not reset the missing location', cause)
  }
}

async function resolveBaseDirectory(
  client: ClaraClient,
  queryClient: QueryClient,
  threadID: string
): Promise<string | null> {
  const cachedThread = queryClient.getQueryData<ClaraThread>(queryKeys.thread(threadID))
  const thread = cachedThread ?? (await client.thread.get({ threadID }))

  let spaces = queryClient.getQueryData<ClaraSpace[]>(queryKeys.spaces)
  if (!spaces || spaces.length === 0) {
    spaces = await client.space.list()
    queryClient.setQueryData(queryKeys.spaces, spaces)
  }

  const projectID = thread.projectID
  const project = spaces.flatMap((space) => space.projects).find((item) => item.id === projectID)
  const directory = thread.location.directory
  const sameDirectory = project?.locations.find(
    (location) =>
      (!thread.harnessID || location.harnessID === thread.harnessID) &&
      (location.canonical === directory || location.directory === directory)
  )
  const location =
    sameDirectory ??
    project?.locations.find((item) => !thread.harnessID || item.harnessID === thread.harnessID) ??
    project?.locations[0]
  return location?.canonical ?? location?.directory ?? null
}
