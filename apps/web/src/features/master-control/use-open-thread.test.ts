import { describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { ThreadWithoutSpaceError } from './master-control'
import { lookupThread } from './use-open-thread'

function clientFor(thread: Partial<ClaraThread>) {
  const get = vi.fn().mockResolvedValue(thread)
  return { client: { thread: { get } } as unknown as ClaraClient, get }
}

describe('lookupThread', () => {
  it("opens the thread in its own Space's route", async () => {
    const { client, get } = clientFor({ id: 'thread-1', spaceID: 'space 2' })
    await expect(lookupThread(client, 'thread-1')).resolves.toMatchObject({
      path: '/s/space%202/t/thread-1',
    })
    expect(get).toHaveBeenCalledWith({ threadID: 'thread-1' })
  })

  it('rejects a thread without a Space', async () => {
    const { client } = clientFor({ id: 'thread-1' })
    await expect(lookupThread(client, 'thread-1')).rejects.toBeInstanceOf(ThreadWithoutSpaceError)
  })
})
