import type { QueryClient } from '@tanstack/react-query'
import type { ClaraSpace, ClaraThread } from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'

import { describeConnectionError, type ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { missingDirectoryRecoveryLocation } from '@/features/projects/project-locations'
import { requestMoveThread } from '@/features/threads/move-thread-request'

type DirectoryDetails = {
  readonly directory?: string
}

type MissingDirectoryErrorBase = {
  readonly message?: string
  readonly status?: number
  readonly details?: DirectoryDetails
  /** Older payloads may still carry the raw SDK error's location field. */
  readonly location?: DirectoryDetails
}

export type MissingDirectoryError = MissingDirectoryErrorBase &
  (
    | { readonly code: 'LocationNotFoundError' }
    /** Compatibility with raw harness SDK errors, which name the error with `_tag`. */
    | { readonly _tag: 'LocationNotFoundError' }
  )

/** The server uses this error when a thread's directory no longer exists. */
export function isMissingDirectoryError(error: unknown): error is MissingDirectoryError {
  if (typeof error !== 'object' || error === null) return false
  const record = error as { readonly code?: unknown; readonly _tag?: unknown }
  return record.code === 'LocationNotFoundError' || record._tag === 'LocationNotFoundError'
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
 * Run a location-bound request, and if its thread directory was deleted, move
 * the thread back to a project location on the same harness and retry once.
 *
 * The retry reuses the same call so prompts, drafts, commands, form replies,
 * approvals, and other thread mutations all recover without each caller
 * duplicating the flow.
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
  error: MissingDirectoryError,
  retry: () => Promise<T>
): Promise<T> {
  const toastID = `missing-location:${threadID}`
  let destination: string
  let thread: ClaraThread

  try {
    thread = await resolveThread(client, queryClient, threadID)
    const missingDirectory = errorDirectory(error) ?? thread.location.directory
    const project = await resolveProject(client, queryClient, thread.projectID)
    const location = missingDirectoryRecoveryLocation(project, thread, missingDirectory)
    const directory = location ? (location.canonical ?? location.directory) : undefined

    if (!directory) {
      toast.error('Location folder is missing', {
        id: toastID,
        description:
          'Clara could not find another location for this project on the same harness. Add or relink a location in project settings, then try again.',
      })
      throw new LocationRecoveryError('Could not resolve the project location', error)
    }
    destination = directory
  } catch (cause) {
    if (isLocationRecoveryError(cause)) throw cause
    toast.error('Location folder is missing', {
      id: toastID,
      description:
        'Clara could not check the project locations. Open the project settings and try again.',
    })
    throw new LocationRecoveryError('Could not resolve the project location', cause)
  }

  toast.info('Location folder is missing', {
    id: toastID,
    description: `Moving this thread back to ${destination} and retrying.`,
  })

  try {
    await client.thread.move({ threadID, directory: destination })
  } catch (cause) {
    toast.error('Could not reset the location folder', {
      id: toastID,
      description: `${describeConnectionError(cause)} Move this thread to another location.`,
      action: { label: 'Move location…', onClick: () => requestMoveThread(thread) },
    })
    throw new LocationRecoveryError('Could not reset the missing location', cause)
  }

  void queryClient.invalidateQueries({ queryKey: ['threads'] })
  void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
  void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.spaces })
  void queryClient.invalidateQueries({ queryKey: queryKeys.messages(threadID) })

  const result = await retry()
  toast.success('Location folder was reset', {
    id: toastID,
    description: `Moved to ${destination} and retried.`,
  })
  return result
}

function errorDirectory(error: MissingDirectoryError): string | undefined {
  return directoryField(error.details) ?? directoryField(error.location)
}

function directoryField(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const directory = (value as { readonly directory?: unknown }).directory
  return typeof directory === 'string' && directory.trim() ? directory : undefined
}

async function resolveThread(
  client: ClaraClient,
  queryClient: QueryClient,
  threadID: string
): Promise<ClaraThread> {
  const cached = queryClient.getQueryData<ClaraThread>(queryKeys.thread(threadID))
  if (cached) return cached

  const thread = await client.thread.get({ threadID })
  queryClient.setQueryData(queryKeys.thread(threadID), thread)
  return thread
}

async function resolveProject(
  client: ClaraClient,
  queryClient: QueryClient,
  projectID: string | undefined
): Promise<ClaraSpace['projects'][number] | undefined> {
  if (!projectID) return undefined
  const findProject = (spaces: readonly ClaraSpace[]) =>
    spaces.flatMap((space) => space.projects).find((item) => item.id === projectID)

  const cached = queryClient.getQueryData<ClaraSpace[]>(queryKeys.spaces)
  const cachedProject = cached ? findProject(cached) : undefined
  if (cachedProject) return cachedProject

  const spaces = await client.space.list()
  queryClient.setQueryData(queryKeys.spaces, spaces)
  return findProject(spaces)
}
