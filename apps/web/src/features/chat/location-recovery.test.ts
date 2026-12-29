import { QueryClient } from '@tanstack/react-query'
import type { ClaraProjectLocation, ClaraSpace, ClaraThread } from '@clara/api-contract'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ClaraApiError, queryKeys, type ClaraClient } from '@clara/sdk'
import { toast } from '@clara/ui/components/sonner'
import {
  isMissingDirectoryError,
  LocationRecoveryError,
  withLocationRecovery,
} from './location-recovery'

vi.mock('@clara/ui/components/sonner', () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}))

function missingDirectory(directory: string | null = '/gone'): ClaraApiError {
  return new ClaraApiError(
    404,
    'LocationNotFoundError',
    `The directory ${directory ?? '/gone'} does not exist on the harness machine`,
    directory === null ? undefined : { directory }
  )
}

function makeLocation(
  input: Partial<ClaraProjectLocation> & {
    id: string
    directory: string
  }
): ClaraProjectLocation {
  return {
    id: input.id,
    projectID: input.projectID ?? 'proj_1',
    harnessID: input.harnessID ?? 'harness-1',
    harnessKind: 'test',
    harnessLabel: input.harnessLabel ?? 'Test harness',
    online: input.online ?? true,
    directory: input.directory,
    canonical: input.canonical ?? input.directory,
    harnessProjectIDs: input.harnessProjectIDs ?? ['hp1'],
    linked: input.linked ?? true,
  }
}

type RecoveryOptions = {
  thread?: ClaraThread
  locations?: ClaraProjectLocation[]
  projectCanonical?: string
  /** `null` omits the project default location. */
  defaultLocationID?: string | null
}

function recoveryContext(options: RecoveryOptions = {}) {
  const thread =
    options.thread ??
    ({
      id: 'ses_1',
      spaceID: 'space_1',
      projectID: 'proj_1',
      harnessID: 'harness-1',
      harnessProjectID: 'hp1',
      location: { directory: '/gone' },
    } as ClaraThread)
  const locations = options.locations ?? [makeLocation({ id: 'location-1', directory: '/base' })]
  const defaultLocationID =
    options.defaultLocationID === undefined
      ? locations[0]?.id
      : options.defaultLocationID === null
        ? undefined
        : options.defaultLocationID
  const spaces: ClaraSpace[] = [
    {
      id: 'space_1',
      time: { created: 0, updated: 0, active: 0 },
      projects: [
        {
          id: 'proj_1',
          spaceID: 'space_1',
          canonical: options.projectCanonical ?? '/base',
          time: { created: 0, updated: 0, active: 0 },
          ...(defaultLocationID ? { defaultLocationID } : {}),
          locations,
        },
      ],
    },
  ]

  const queryClient = new QueryClient()
  queryClient.setQueryData<ClaraThread>(queryKeys.thread('ses_1'), thread)
  queryClient.setQueryData<ClaraSpace[]>(queryKeys.spaces, spaces)

  const move = vi.fn().mockResolvedValue(undefined)
  const get = vi.fn().mockResolvedValue(thread)
  const list = vi.fn().mockResolvedValue(spaces)
  const client = {
    thread: { get, move },
    space: { list },
  } as unknown as ClaraClient

  return { client, queryClient, move, get, list, thread, spaces }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('isMissingDirectoryError', () => {
  it('matches the API error code with status and directory details', () => {
    const error = missingDirectory()
    expect(error.status).toBe(404)
    expect(error.code).toBe('LocationNotFoundError')
    expect(isMissingDirectoryError(error)).toBe(true)
  })

  it('matches the API error code without details', () => {
    expect(isMissingDirectoryError(missingDirectory(null))).toBe(true)
  })

  it('ignores other API errors and plain errors', () => {
    expect(isMissingDirectoryError(new ClaraApiError(404, 'ThreadNotFoundError', 'missing'))).toBe(
      false
    )
    expect(isMissingDirectoryError(new Error('Location not found: /gone'))).toBe(false)
    expect(isMissingDirectoryError({ _tag: 'ThreadNotFoundError' })).toBe(false)
    expect(isMissingDirectoryError(null)).toBe(false)
  })

  it('accepts raw tagged harness errors', () => {
    expect(isMissingDirectoryError({ _tag: 'LocationNotFoundError' })).toBe(true)
  })
})

describe('withLocationRecovery', () => {
  it('moves to the project location and retries once', async () => {
    const { client, queryClient, move } = recoveryContext()
    const send = vi.fn().mockRejectedValueOnce(missingDirectory()).mockResolvedValueOnce('sent')

    const result = await withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)

    expect(result).toBe('sent')
    expect(move).toHaveBeenCalledWith({ threadID: 'ses_1', directory: '/base' })
    expect(send).toHaveBeenCalledTimes(2)
    expect(toast.success).toHaveBeenCalledTimes(1)
  })

  it('does not move back to the missing directory', async () => {
    const { client, queryClient, move } = recoveryContext({
      locations: [
        makeLocation({ id: 'gone', directory: '/gone' }),
        makeLocation({ id: 'main', directory: '/base' }),
      ],
      defaultLocationID: 'gone',
      projectCanonical: '/base',
    })
    const send = vi.fn().mockRejectedValueOnce(missingDirectory()).mockResolvedValueOnce('sent')

    await withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)

    expect(move).toHaveBeenCalledWith({ threadID: 'ses_1', directory: '/base' })
  })

  it('falls back to the thread location when error details omit the directory', async () => {
    const { client, queryClient, move } = recoveryContext({
      locations: [
        makeLocation({ id: 'gone', directory: '/gone/' }),
        makeLocation({ id: 'main', directory: '/base' }),
      ],
      defaultLocationID: 'gone',
      projectCanonical: '/base',
    })
    const send = vi.fn().mockRejectedValueOnce(missingDirectory(null)).mockResolvedValueOnce('ok')

    await withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)

    expect(move).toHaveBeenCalledWith({ threadID: 'ses_1', directory: '/base' })
  })

  it('prefers the project default location over an arbitrary first location', async () => {
    const { client, queryClient, move } = recoveryContext({
      locations: [
        makeLocation({ id: 'first', directory: '/first' }),
        makeLocation({ id: 'main', directory: '/main' }),
        makeLocation({ id: 'default', directory: '/default' }),
      ],
      defaultLocationID: 'default',
      projectCanonical: '/main',
    })
    const send = vi.fn().mockRejectedValueOnce(missingDirectory()).mockResolvedValueOnce('ok')

    await withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)

    expect(move).toHaveBeenCalledWith({ threadID: 'ses_1', directory: '/default' })
  })

  it('prefers the canonical main location when no default is set', async () => {
    const { client, queryClient, move } = recoveryContext({
      locations: [
        makeLocation({ id: 'first', directory: '/first' }),
        makeLocation({ id: 'main', directory: '/main' }),
      ],
      defaultLocationID: null,
      projectCanonical: '/main',
    })
    const send = vi.fn().mockRejectedValueOnce(missingDirectory()).mockResolvedValueOnce('ok')

    await withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)

    expect(move).toHaveBeenCalledWith({ threadID: 'ses_1', directory: '/main' })
  })

  it('never moves the thread to another harness', async () => {
    const { client, queryClient, move } = recoveryContext({
      locations: [
        makeLocation({ id: 'other', harnessID: 'harness-2', directory: '/other' }),
        makeLocation({ id: 'same', harnessID: 'harness-1', directory: '/base' }),
      ],
      defaultLocationID: 'other',
    })
    const send = vi.fn().mockRejectedValueOnce(missingDirectory()).mockResolvedValueOnce('ok')

    await withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)

    expect(move).toHaveBeenCalledWith({ threadID: 'ses_1', directory: '/base' })
  })

  it('reports a recovery error when only another harness or missing location remains', async () => {
    const { client, queryClient, move } = recoveryContext({
      locations: [
        makeLocation({ id: 'gone', harnessID: 'harness-1', directory: '/gone' }),
        makeLocation({ id: 'other', harnessID: 'harness-2', directory: '/other' }),
      ],
      defaultLocationID: 'other',
    })
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const send = vi.fn().mockRejectedValueOnce(missingDirectory())

    await expect(
      withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)
    ).rejects.toBeInstanceOf(LocationRecoveryError)
    expect(move).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)
    expect(invalidate).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(
      'Location folder is missing',
      expect.objectContaining({ description: expect.stringContaining('project settings') })
    )
  })

  it('reports a recovery error when the move fails', async () => {
    const { client, queryClient, move } = recoveryContext()
    const failure = new Error('move denied')
    move.mockRejectedValueOnce(failure)
    const send = vi.fn().mockRejectedValueOnce(missingDirectory())

    const error = await withLocationRecovery(
      { client, queryClient, threadID: 'ses_1' },
      send
    ).catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(LocationRecoveryError)
    expect((error as LocationRecoveryError).reason).toBe(failure)
    expect(send).toHaveBeenCalledTimes(1)
    expect(move).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith(
      'Could not reset the location folder',
      expect.objectContaining({
        description: expect.stringContaining('move denied'),
        action: expect.objectContaining({ label: 'Move location…' }),
      })
    )
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('preserves the real retry error after a successful move', async () => {
    const { client, queryClient, move } = recoveryContext()
    const retryFailure = new Error('provider auth')
    const send = vi
      .fn()
      .mockRejectedValueOnce(missingDirectory())
      .mockRejectedValueOnce(retryFailure)
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    await expect(
      withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)
    ).rejects.toBe(retryFailure)
    expect(move).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(2)
    expect(invalidate).toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('invalidates thread, list, archived, space, and message queries after moving', async () => {
    const { client, queryClient } = recoveryContext()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const send = vi.fn().mockRejectedValueOnce(missingDirectory()).mockResolvedValueOnce('sent')

    await withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['threads'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.archivedThreadsRoot })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.thread('ses_1') })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.spaces })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.messages('ses_1') })
  })

  it('fetches and caches the thread and spaces when they are not loaded', async () => {
    const { client, queryClient, get, list, move, thread, spaces } = recoveryContext()
    queryClient.removeQueries({ queryKey: queryKeys.thread('ses_1') })
    queryClient.removeQueries({ queryKey: queryKeys.spaces })
    const send = vi.fn().mockRejectedValueOnce(missingDirectory(null)).mockResolvedValueOnce('sent')

    await withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)

    expect(get).toHaveBeenCalledWith({ threadID: 'ses_1' })
    expect(list).toHaveBeenCalledTimes(1)
    expect(queryClient.getQueryData(queryKeys.thread('ses_1'))).toBe(thread)
    expect(queryClient.getQueryData(queryKeys.spaces)).toBe(spaces)
    expect(move).toHaveBeenCalledWith({ threadID: 'ses_1', directory: '/base' })
  })

  it('refreshes a stale cached space list when the project is missing', async () => {
    const { client, queryClient, list, move, spaces } = recoveryContext()
    queryClient.setQueryData(queryKeys.spaces, [])
    const send = vi.fn().mockRejectedValueOnce(missingDirectory()).mockResolvedValueOnce('sent')

    await withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)

    expect(list).toHaveBeenCalledTimes(1)
    expect(queryClient.getQueryData(queryKeys.spaces)).toEqual(spaces)
    expect(move).toHaveBeenCalledWith({ threadID: 'ses_1', directory: '/base' })
  })

  it('leaves unrelated errors alone', async () => {
    const { client, queryClient, move } = recoveryContext()
    const failure = new Error('provider auth')
    const send = vi.fn().mockRejectedValueOnce(failure)

    await expect(
      withLocationRecovery({ client, queryClient, threadID: 'ses_1' }, send)
    ).rejects.toBe(failure)
    expect(move).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)
  })
})
