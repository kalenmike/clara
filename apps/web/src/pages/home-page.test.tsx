import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraProjectLocation, ClaraSpace } from '@clara/api-contract'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { HomePage } from '@/pages/home-page'

const mocks = vi.hoisted(() => ({
  readLastSpace: vi.fn(() => null),
  readLastProject: vi.fn(() => null),
  readLastLocation: vi.fn(() => null),
}))

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ status: 'connected' }),
}))

vi.mock('@/features/background/use-matrix-rain', () => ({
  useMatrixRain: () => ({ enabled: false, setEnabled: () => {} }),
}))

vi.mock('@/features/threads/use-new-thread', () => ({
  useNewThread: () => ({ startNew: () => {}, canStart: false, pending: false }),
}))

vi.mock('@/lib/storage', () => mocks)

vi.mock('@/components/start/recent-threads-card', () => ({
  RecentThreadsCard: () => null,
}))

const spaceMocks = vi.hoisted(() => ({ space: null as ClaraSpace | null }))

vi.mock('@/features/spaces/use-spaces', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/spaces/use-spaces')>()
  return {
    ...actual,
    useSpaces: () => ({ data: spaceMocks.space ? [spaceMocks.space] : [], isLoading: false }),
    useArchivedSpaces: () => ({ data: [], isLoading: false }),
  }
})

const offlineLocation: ClaraProjectLocation = {
  id: 'location-1',
  projectID: 'project-1',
  harnessID: 'harness-1',
  harnessKind: 'claude',
  harnessLabel: 'Claude Code',
  online: false,
  directory: '/work',
  harnessProjectIDs: [],
  linked: true,
}

const space: ClaraSpace = {
  id: 'space-1',
  name: 'Clara',
  time: { created: 1, updated: 2, active: 3 },
  projects: [
    {
      id: 'project-1',
      spaceID: 'space-1',
      canonical: '/work',
      time: { created: 1, updated: 2 },
      locations: [offlineLocation],
    },
  ],
}

function renderHomePage(): string {
  return renderToStaticMarkup(
    <TooltipProvider>
      <MemoryRouter initialEntries={['/s/space-1']}>
        <Routes>
          <Route path="/s/:spaceId" element={<HomePage />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>
  )
}

describe('HomePage', () => {
  it('keeps Space settings reachable when the selected location is offline', () => {
    spaceMocks.space = space

    const html = renderHomePage()

    expect(html).toContain('Claude Code is offline')
    expect(html).toContain('href="/settings/spaces/space-1"')
    expect(html).toContain('aria-label="Settings for Clara"')
  })
})
