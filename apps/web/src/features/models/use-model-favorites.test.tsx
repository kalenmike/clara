import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraModelFavorite } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useModelFavorites } from '@/features/models/use-model-favorites'

const mocks = vi.hoisted(() => ({
  client: {
    modelFavorites: {
      get: vi.fn(),
      update: vi.fn(),
    },
  },
  toast: { error: vi.fn() },
}))

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ client: mocks.client }),
}))

vi.mock('@clara/ui/components/sonner', () => ({
  toast: mocks.toast,
}))

const sonnet: ClaraModelFavorite = {
  harnessKind: 'opencode',
  providerID: 'anthropic',
  modelID: 'claude-sonnet-4-5',
}
const gpt: ClaraModelFavorite = {
  harnessKind: 'opencode',
  providerID: 'openai',
  modelID: 'gpt-5',
}

beforeEach(() => {
  mocks.client.modelFavorites.get.mockReset()
  mocks.client.modelFavorites.update.mockReset()
  mocks.toast.error.mockReset()
  mocks.client.modelFavorites.get.mockResolvedValue({ favorites: [sonnet] })
  mocks.client.modelFavorites.update.mockImplementation(
    async (input: { add?: ClaraModelFavorite[]; remove?: ClaraModelFavorite[] }) => ({
      favorites: [...(input.remove?.length ? [] : [sonnet]), ...(input.add ?? [])],
    })
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

function readHook(queryClient: QueryClient) {
  let result: ReturnType<typeof useModelFavorites> | undefined
  function Probe() {
    result = useModelFavorites()
    return null
  }
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>
  )
  if (!result) throw new Error('useModelFavorites did not render')
  return result
}

function loadedClient(favorites: ClaraModelFavorite[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  queryClient.setQueryData(queryKeys.modelFavorites, { favorites })
  return queryClient
}

describe('useModelFavorites', () => {
  it('exposes the normalized shared list and per-triple membership', () => {
    const result = readHook(loadedClient([sonnet, { ...sonnet, providerID: ' anthropic ' }]))

    expect(result.hasData).toBe(true)
    expect(result.favorites).toEqual([sonnet])
    expect(result.favoriteKeys.has('["opencode","anthropic","claude-sonnet-4-5"]')).toBe(true)
    expect(result.favoriteKeys.has('["opencode","openai","gpt-5"]')).toBe(false)
    expect(typeof result.toggleFavorite).toBe('function')
  })

  it('optimistically adds and removes the whole triple and sends a patch', async () => {
    const queryClient = loadedClient([sonnet])
    const result = readHook(queryClient)

    result.toggleFavorite!(gpt)
    expect(queryClient.getQueryData(queryKeys.modelFavorites)).toEqual({
      favorites: [sonnet, gpt],
    })
    await vi.waitFor(() => {
      expect(mocks.client.modelFavorites.update).toHaveBeenCalledWith({ add: [gpt] })
    })

    const next = readHook(queryClient)
    next.toggleFavorite!({ ...sonnet, providerID: ' anthropic ' })
    expect(queryClient.getQueryData(queryKeys.modelFavorites)).toEqual({
      favorites: [gpt],
    })
    await vi.waitFor(() => {
      expect(mocks.client.modelFavorites.update).toHaveBeenCalledWith({ remove: [sonnet] })
    })
  })

  it('rolls back an optimistic change and reports a failure', async () => {
    const queryClient = loadedClient([sonnet])
    const result = readHook(queryClient)
    mocks.client.modelFavorites.update.mockRejectedValueOnce(new Error('hub offline'))

    result.toggleFavorite!(gpt)

    await vi.waitFor(() => {
      expect(mocks.toast.error).toHaveBeenCalledWith('Could not add the favorite model')
    })
    expect(queryClient.getQueryData(queryKeys.modelFavorites)).toEqual({
      favorites: [sonnet],
    })
  })

  it('hides the toggle until the hub has answered', () => {
    const result = readHook(new QueryClient())
    expect(result.toggleFavorite).toBeUndefined()
    expect(result.pending).toBe(true)
  })
})
