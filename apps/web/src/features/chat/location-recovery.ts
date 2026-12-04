import type { QueryClient } from '@tanstack/react-query'
import type { ClaraSession, ClaraSpace } from '@clara/api-contract'
import { toast } from 'sonner'

import { describeConnectionError, type ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'

type LocationNotFoundError = {
  readonly _tag: 'LocationNotFoundError'
  readonly location: { readonly directory: string }
  readonly message: string
}

/** The server uses this error when a session's directory no longer exists. */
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
  sessionID: string
}

/**
 * Run a message-sending request, and if its session directory was deleted,
 * move the session back to the project's canonical location and retry once.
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
  { client, queryClient, sessionID }: RecoveryContext,
  error: LocationNotFoundError,
  retry: () => Promise<T>
): Promise<T> {
  const toastID = `missing-location:${sessionID}`
  try {
    const baseDirectory = await resolveBaseDirectory(client, queryClient, sessionID)
    if (!baseDirectory || baseDirectory === error.location.directory) {
      toast.error('Location folder is missing', {
        id: toastID,
        description: 'Clara could not find the project location to move this session back to.',
      })
      throw new LocationRecoveryError('Could not resolve the project location', error)
    }

    toast.info('Location folder is missing', {
      id: toastID,
      description: "Moving this session back to the project's main location and retrying.",
    })

    await client.session.move({ sessionID, directory: baseDirectory })
    void queryClient.invalidateQueries({ queryKey: ['sessions'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.archivedSessionsRoot })
    void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.messages(sessionID) })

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
  sessionID: string
): Promise<string | null> {
  const cachedSession = queryClient.getQueryData<ClaraSession>(queryKeys.session(sessionID))
  const session = cachedSession ?? (await client.session.get({ sessionID }))

  let spaces = queryClient.getQueryData<ClaraSpace[]>(queryKeys.spaces)
  if (!spaces || spaces.length === 0) {
    spaces = await client.space.list()
    queryClient.setQueryData(queryKeys.spaces, spaces)
  }

  const projectID = session.projectID
  const project = spaces.flatMap((space) => space.projects).find((item) => item.id === projectID)
  const directory = session.location.directory
  const sameDirectory = project?.locations.find(
    (location) =>
      (!session.harnessID || location.harnessID === session.harnessID) &&
      (location.canonical === directory || location.directory === directory)
  )
  const location =
    sameDirectory ??
    project?.locations.find((item) => !session.harnessID || item.harnessID === session.harnessID) ??
    project?.locations[0]
  return location?.canonical ?? location?.directory ?? null
}
