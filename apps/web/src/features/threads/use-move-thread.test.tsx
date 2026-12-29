import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@clara/sdk'
import { invalidateMovedThread, moveThreadInvalidationKeys, useMoveThread } from './use-move-thread'

const mocks = vi.hoisted(() => ({
  client: { thread: { move: vi.fn() } },
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ client: mocks.client }),
}))

vi.mock('@clara/ui/components/sonner', () => ({
  toast: mocks.toast,
}))

beforeEach(() => {
  mocks.client.thread.move.mockReset()
  mocks.toast.success.mockReset()
  mocks.toast.error.mockReset()
})

function readMoveThread(queryClient: QueryClient) {
  let result: ReturnType<typeof useMoveThread> | undefined
  function Probe() {
    result = useMoveThread()
    return null
  }
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>
  )
  if (!result) throw new Error('useMoveThread did not render')
  return result
}

describe('moveThreadInvalidationKeys', () => {
  it('covers the thread, lists, spaces, messages, catalogs, and VCS caches', () => {
    const keys = moveThreadInvalidationKeys('thread-1')

    expect(keys).toContainEqual(['threads'])
    expect(keys).toContainEqual(queryKeys.archivedThreadsRoot)
    expect(keys).toContainEqual(queryKeys.thread('thread-1'))
    expect(keys).toContainEqual(queryKeys.messages('thread-1'))
    expect(keys).toContainEqual(queryKeys.threadInbox('thread-1'))
    expect(keys).toContainEqual(queryKeys.threadMailbox('thread-1'))
    expect(keys).toContainEqual(['thread-modes', 'thread-1'])
    expect(keys).toContainEqual(queryKeys.spaces)
    expect(keys).toContainEqual(queryKeys.archivedSpaces)
    for (const root of [
      'agents',
      'models',
      'providers',
      'commands',
      'skills',
      'references',
      'vcs',
      'git',
    ]) {
      expect(keys).toContainEqual([root])
    }
  })
})

describe('invalidateMovedThread', () => {
  it('invalidates every affected query key', () => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue()
    const keys = moveThreadInvalidationKeys('thread-1')

    invalidateMovedThread(queryClient, 'thread-1')

    expect(invalidate).toHaveBeenCalledTimes(keys.length)
    for (const queryKey of keys) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey })
    }
  })
})

describe('useMoveThread', () => {
  it('moves the thread, invalidates caches, and reports success', async () => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue()
    mocks.client.thread.move.mockResolvedValue(undefined)
    const mutation = readMoveThread(queryClient)

    await mutation.mutateAsync({ threadID: 'thread-1', directory: '/work/app' })

    expect(mocks.client.thread.move).toHaveBeenCalledWith({
      threadID: 'thread-1',
      directory: '/work/app',
    })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['threads'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.thread('thread-1') })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.spaces })
    expect(mocks.toast.success).toHaveBeenCalledWith('Thread moved', {
      description: 'This thread now runs in app.',
    })
  })

  it('reports a readable error when the move fails', async () => {
    const queryClient = new QueryClient()
    mocks.client.thread.move.mockRejectedValue(new Error('Location folder is missing'))
    const mutation = readMoveThread(queryClient)

    await expect(
      mutation.mutateAsync({ threadID: 'thread-1', directory: '/work/app' })
    ).rejects.toThrow('Location folder is missing')

    expect(mocks.toast.success).not.toHaveBeenCalled()
    expect(mocks.toast.error).toHaveBeenCalledWith('Could not move the thread', {
      description: 'Location folder is missing',
    })
  })
})
