import { describe, expect, it, vi } from 'vitest'
import type { QueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import { ClaraApiError, queryKeys, type ClaraClient } from '@clara/sdk'
import { clearThreadMailboxOnEngage } from './engage'

type ThreadOptions = {
  archived?: boolean
  snoozed?: boolean
  metadata?: ClaraThread['metadata']
}

function harness({ archived = false, snoozed = false, metadata }: ThreadOptions = {}) {
  const thread = {
    id: 'ses_1',
    metadata: {
      ...(metadata ?? {}),
      ...(snoozed ? { snoozed: true } : {}),
    },
    time: { created: 0, updated: 0, ...(archived ? { archived: 12 } : {}) },
  } as ClaraThread
  const client = {
    thread: {
      get: vi.fn(() => Promise.resolve(thread)),
      update: vi.fn(() => Promise.resolve(thread)),
    },
  } as unknown as ClaraClient
  const queryClient = {
    getQueryData: vi.fn(() => thread),
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(() => Promise.resolve()),
  } as unknown as QueryClient
  return { thread, client, queryClient }
}

describe('clearThreadMailboxOnEngage', () => {
  it('leaves a thread without a mailbox marker alone', async () => {
    const { client, queryClient } = harness({ metadata: { pinned: true } })

    await clearThreadMailboxOnEngage(client, queryClient, 'ses_1')

    expect(client.thread.update).not.toHaveBeenCalled()
    expect(queryClient.setQueryData).not.toHaveBeenCalled()
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
  })

  it('clears the snooze marker and keeps the other metadata keys', async () => {
    const { client, queryClient } = harness({ snoozed: true, metadata: { pinned: true } })

    await clearThreadMailboxOnEngage(client, queryClient, 'ses_1')

    expect(client.thread.update).toHaveBeenCalledWith({
      threadID: 'ses_1',
      metadata: { pinned: true },
    })
    expect(queryClient.setQueryData).toHaveBeenCalledWith(queryKeys.thread('ses_1'), {
      id: 'ses_1',
      metadata: { pinned: true },
      time: { created: 0, updated: 0 },
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['threads'] })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: queryKeys.archivedThreadsRoot,
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: queryKeys.thread('ses_1'),
    })
  })

  it('clears the archive marker and drops its timestamp', async () => {
    const { client, queryClient } = harness({ archived: true })

    await clearThreadMailboxOnEngage(client, queryClient, 'ses_1')

    expect(client.thread.update).toHaveBeenCalledWith({
      threadID: 'ses_1',
      archived: false,
    })
    expect(queryClient.setQueryData).toHaveBeenCalledWith(queryKeys.thread('ses_1'), {
      id: 'ses_1',
      metadata: {},
      time: { created: 0, updated: 0 },
    })
  })

  it('clears both markers in one write', async () => {
    const { client, queryClient } = harness({
      archived: true,
      snoozed: true,
      metadata: { pinned: true },
    })

    await clearThreadMailboxOnEngage(client, queryClient, 'ses_1')

    expect(client.thread.update).toHaveBeenCalledOnce()
    expect(client.thread.update).toHaveBeenCalledWith({
      threadID: 'ses_1',
      archived: false,
      metadata: { pinned: true },
    })
    expect(queryClient.setQueryData).toHaveBeenCalledWith(queryKeys.thread('ses_1'), {
      id: 'ses_1',
      metadata: { pinned: true },
      time: { created: 0, updated: 0 },
    })
  })

  it('does not block the caller when the write fails', async () => {
    const { client, queryClient } = harness({ archived: true })
    vi.mocked(client.thread.update).mockRejectedValueOnce(new Error('offline'))
    vi.stubGlobal('window', { localStorage: { getItem: () => null } })

    await expect(clearThreadMailboxOnEngage(client, queryClient, 'ses_1')).resolves.toBeUndefined()
    expect(queryClient.setQueryData).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('leaves a missing location error for the following action to recover', async () => {
    const { client, queryClient } = harness({ archived: true })
    vi.mocked(client.thread.update).mockRejectedValueOnce(
      new ClaraApiError(404, 'LocationNotFoundError', 'The directory is missing', {
        directory: '/gone',
      })
    )

    await expect(clearThreadMailboxOnEngage(client, queryClient, 'ses_1')).resolves.toBeUndefined()
    expect(queryClient.setQueryData).not.toHaveBeenCalled()
  })
})
