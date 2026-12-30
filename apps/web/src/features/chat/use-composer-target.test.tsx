import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ClaraThread } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Composer } from '@/components/chat/composer'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { useComposerTarget } from './use-composer-target'

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ client: {}, status: 'connected' }),
}))

afterEach(() => vi.unstubAllGlobals())

const thread = {
  id: 'ses_1',
  harnessProjectID: 'hp1',
  location: { directory: '/base' },
  time: { created: 0, updated: 0 },
} as ClaraThread

async function failedThreadClient(cached?: ClaraThread): Promise<QueryClient> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false } },
  })
  const queryKey = queryKeys.thread('ses_1')
  if (cached) queryClient.setQueryData(queryKey, cached)
  await queryClient.prefetchQuery({
    queryKey,
    queryFn: () => Promise.reject(new Error('Adapter disconnected')),
    staleTime: 0,
  })
  expect(queryClient.getQueryState(queryKey)?.status).toBe('error')
  return queryClient
}

function readDisabled(queryClient: QueryClient): boolean {
  let disabled: boolean | undefined
  function Probe() {
    disabled = useComposerTarget('ses_1').disabled
    return null
  }
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>
  )
  return disabled!
}

describe('useComposerTarget', () => {
  it('stays enabled when a refetch fails but the thread is cached', async () => {
    expect(readDisabled(await failedThreadClient(thread))).toBe(false)
  })

  it('is disabled on a thread its harness only lets us read', async () => {
    expect(readDisabled(await failedThreadClient({ ...thread, readOnly: true }))).toBe(true)
  })

  it('is disabled when the thread never loaded', async () => {
    expect(readDisabled(await failedThreadClient())).toBe(true)
  })
})

describe('Composer', () => {
  it('keeps unsent text editable while sending is unavailable', () => {
    const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('window', {
      localStorage: storage,
      matchMedia: () => ({ matches: false }),
    })
    const noop = () => undefined
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <Composer
            thread={undefined}
            threadID="ses_1"
            directory={undefined}
            busy={false}
            ready={false}
            disabled
            focusSignal={0}
            modelRequest={0}
            agentRequest={0}
            menuMode={null}
            planReady={false}
            initialDraft={{ text: 'my unsent draft', files: [] }}
            onDraftChange={noop}
            onEditComplete={noop}
            onEditFilesChange={noop}
            onSent={noop}
            onCycleMode={noop}
            onStageAgent={noop}
            onStageMode={noop}
            onStageModel={noop}
          />
        </TooltipProvider>
      </QueryClientProvider>
    )
    const textarea = /<textarea[^>]*>[^<]*/.exec(html)?.[0]
    expect(textarea).toContain('my unsent draft')
    expect(textarea).not.toMatch(/ (disabled|readonly)=/i)
  })
})
