import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ClaraSpace, ClaraThread } from '@clara/api-contract'
import { ClaraApiError, queryKeys } from '@clara/sdk'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useCompactThread, useSwitchModel } from '@/features/chat/use-chat'
import { useRejectForm, useReplyForm } from '@/features/chat/use-forms'
import { useReplyPermission } from '@/features/chat/use-permissions'
import {
  useCommitRetract,
  useRetractMessage,
  useUnretractMessage,
} from '@/features/chat/use-retract-message'

const state = vi.hoisted(() => ({ client: null as unknown }))

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ client: state.client }),
}))

vi.mock('@clara/ui/components/sonner', () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}))

function missingDirectory(): ClaraApiError {
  return new ClaraApiError(404, 'LocationNotFoundError', 'The directory is missing', {
    directory: '/gone',
  })
}

function setup() {
  const thread = {
    id: 'ses_1',
    spaceID: 'space_1',
    projectID: 'proj_1',
    harnessID: 'harness-1',
    harnessProjectID: 'hp1',
    location: { directory: '/gone' },
    time: { created: 0, updated: 0 },
  } as ClaraThread
  const spaces: ClaraSpace[] = [
    {
      id: 'space_1',
      time: { created: 0, updated: 0, active: 0 },
      projects: [
        {
          id: 'proj_1',
          spaceID: 'space_1',
          canonical: '/base',
          time: { created: 0, updated: 0, active: 0 },
          locations: [
            {
              id: 'location-1',
              projectID: 'proj_1',
              harnessID: 'harness-1',
              harnessKind: 'test',
              harnessLabel: 'Test harness',
              online: true,
              directory: '/base',
              canonical: '/base',
              harnessProjectIDs: ['hp1'],
              linked: true,
            },
          ],
        },
      ],
    },
  ]
  const move = vi.fn().mockResolvedValue(undefined)
  const client = {
    thread: {
      get: vi.fn().mockResolvedValue(thread),
      move,
      switchModel: vi.fn(),
      compact: vi.fn(),
      retract: vi.fn(),
      unretract: vi.fn(),
      commitRetract: vi.fn(),
      form: {
        reply: vi.fn(),
        cancel: vi.fn(),
      },
    },
    space: { list: vi.fn().mockResolvedValue(spaces) },
    permission: { reply: vi.fn() },
  }
  state.client = client
  const queryClient = new QueryClient()
  queryClient.setQueryData(queryKeys.thread('ses_1'), thread)
  queryClient.setQueryData(queryKeys.spaces, spaces)
  return { client, queryClient, move }
}

function renderHook<T>(queryClient: QueryClient, useHook: () => T): T {
  let result: T | undefined
  function Probe() {
    result = useHook()
    return null
  }
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>
  )
  if (result === undefined) throw new Error('hook did not render')
  return result
}

async function recoversAfterMissingDirectory(
  operation: () => Promise<unknown>,
  method: ReturnType<typeof vi.fn>,
  move: ReturnType<typeof vi.fn>
): Promise<void> {
  method.mockRejectedValueOnce(missingDirectory()).mockResolvedValueOnce('ok')
  await expect(operation()).resolves.toBe('ok')
  expect(move).toHaveBeenCalledWith({ threadID: 'ses_1', directory: '/base' })
  expect(method).toHaveBeenCalledTimes(2)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('location recovery in chat hooks', () => {
  it('recovers model switches', async () => {
    const { client, queryClient, move } = setup()
    const mutation = renderHook(queryClient, () => useSwitchModel('ses_1'))

    await recoversAfterMissingDirectory(
      () => mutation.mutateAsync({ id: 'model-1', providerID: 'provider-1' }),
      client.thread.switchModel,
      move
    )
    expect(client.thread.switchModel).toHaveBeenCalledTimes(2)
  })

  it('recovers thread compaction', async () => {
    const { client, queryClient, move } = setup()
    const mutation = renderHook(queryClient, () => useCompactThread('ses_1'))

    await recoversAfterMissingDirectory(() => mutation.mutateAsync(), client.thread.compact, move)
    expect(client.thread.compact).toHaveBeenCalledTimes(2)
  })

  it('recovers form replies and rejections', async () => {
    const { client, queryClient, move } = setup()
    const reply = renderHook(queryClient, () => useReplyForm('ses_1'))
    const reject = renderHook(queryClient, () => useRejectForm('ses_1'))

    await recoversAfterMissingDirectory(
      () => reply.mutateAsync({ formID: 'form-1', answer: { question: 'yes' } }),
      client.thread.form.reply,
      move
    )
    move.mockClear()
    await recoversAfterMissingDirectory(
      () => reject.mutateAsync({ formID: 'form-1' }),
      client.thread.form.cancel,
      move
    )
    expect(client.thread.form.reply).toHaveBeenCalledTimes(2)
    expect(client.thread.form.cancel).toHaveBeenCalledTimes(2)
  })

  it('recovers permission replies', async () => {
    const { client, queryClient, move } = setup()
    const mutation = renderHook(queryClient, () => useReplyPermission())

    await recoversAfterMissingDirectory(
      () =>
        mutation.mutateAsync({
          threadID: 'ses_1',
          requestID: 'request-1',
          decision: 'once',
        }),
      client.permission.reply,
      move
    )
    expect(client.permission.reply).toHaveBeenCalledTimes(2)
  })

  it('recovers retract, unretract, and commit retract', async () => {
    const { client, queryClient, move } = setup()
    const retract = renderHook(queryClient, () => useRetractMessage('ses_1'))
    const unretract = renderHook(queryClient, () => useUnretractMessage('ses_1'))
    const commit = renderHook(queryClient, () => useCommitRetract('ses_1'))

    await recoversAfterMissingDirectory(
      () => retract.mutateAsync({ messageID: 'message-1' }),
      client.thread.retract,
      move
    )
    move.mockClear()
    await recoversAfterMissingDirectory(
      () => unretract.mutateAsync(),
      client.thread.unretract,
      move
    )
    move.mockClear()
    await recoversAfterMissingDirectory(
      () => commit.mutateAsync(),
      client.thread.commitRetract,
      move
    )
    expect(client.thread.retract).toHaveBeenCalledTimes(2)
    expect(client.thread.unretract).toHaveBeenCalledTimes(2)
    expect(client.thread.commitRetract).toHaveBeenCalledTimes(2)
  })
})
