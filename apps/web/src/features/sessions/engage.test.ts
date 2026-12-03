import { describe, expect, it, vi } from 'vitest'
import type { QueryClient } from '@tanstack/react-query'
import type { ClaraSession } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { clearSessionMailboxOnEngage } from './engage'

type SessionOptions = {
  archived?: boolean
  snoozed?: boolean
  metadata?: ClaraSession['metadata']
}

function harness({ archived = false, snoozed = false, metadata }: SessionOptions = {}) {
  const session = {
    id: 'ses_1',
    metadata: {
      ...(metadata ?? {}),
      ...(snoozed ? { snoozed: true } : {}),
    },
    time: { created: 0, updated: 0, ...(archived ? { archived: 12 } : {}) },
  } as ClaraSession
  const client = {
    session: {
      get: vi.fn(() => Promise.resolve(session)),
      update: vi.fn(() => Promise.resolve(session)),
    },
  } as unknown as ClaraClient
  const queryClient = {
    getQueryData: vi.fn(() => session),
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(() => Promise.resolve()),
  } as unknown as QueryClient
  return { session, client, queryClient }
}

describe('clearSessionMailboxOnEngage', () => {
  it('leaves a session without a mailbox marker alone', async () => {
    const { client, queryClient } = harness({ metadata: { pinned: true } })

    await clearSessionMailboxOnEngage(client, queryClient, 'ses_1')

    expect(client.session.update).not.toHaveBeenCalled()
    expect(queryClient.setQueryData).not.toHaveBeenCalled()
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
  })

  it('clears the snooze marker and keeps the other metadata keys', async () => {
    const { client, queryClient } = harness({ snoozed: true, metadata: { pinned: true } })

    await clearSessionMailboxOnEngage(client, queryClient, 'ses_1')

    expect(client.session.update).toHaveBeenCalledWith({
      sessionID: 'ses_1',
      metadata: { pinned: true },
    })
    expect(queryClient.setQueryData).toHaveBeenCalledWith(queryKeys.session('ses_1'), {
      id: 'ses_1',
      metadata: { pinned: true },
      time: { created: 0, updated: 0 },
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['sessions'] })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: queryKeys.archivedSessionsRoot,
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: queryKeys.session('ses_1'),
    })
  })

  it('clears the archive marker and drops its timestamp', async () => {
    const { client, queryClient } = harness({ archived: true })

    await clearSessionMailboxOnEngage(client, queryClient, 'ses_1')

    expect(client.session.update).toHaveBeenCalledWith({
      sessionID: 'ses_1',
      archived: false,
    })
    expect(queryClient.setQueryData).toHaveBeenCalledWith(queryKeys.session('ses_1'), {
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

    await clearSessionMailboxOnEngage(client, queryClient, 'ses_1')

    expect(client.session.update).toHaveBeenCalledOnce()
    expect(client.session.update).toHaveBeenCalledWith({
      sessionID: 'ses_1',
      archived: false,
      metadata: { pinned: true },
    })
    expect(queryClient.setQueryData).toHaveBeenCalledWith(queryKeys.session('ses_1'), {
      id: 'ses_1',
      metadata: { pinned: true },
      time: { created: 0, updated: 0 },
    })
  })

  it('does not block the caller when the write fails', async () => {
    const { client, queryClient } = harness({ archived: true })
    vi.mocked(client.session.update).mockRejectedValueOnce(new Error('offline'))
    vi.stubGlobal('window', { localStorage: { getItem: () => null } })

    await expect(clearSessionMailboxOnEngage(client, queryClient, 'ses_1')).resolves.toBeUndefined()
    expect(queryClient.setQueryData).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
