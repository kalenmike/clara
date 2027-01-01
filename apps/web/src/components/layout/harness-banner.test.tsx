import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HarnessBanner } from './harness-banner.tsx'
import type {
  HarnessBannerHarness,
  HarnessBannerLocation,
  HarnessOfflineIssue,
} from './harness-banner-state.ts'

const state = vi.hoisted(() => ({
  status: 'connected',
  space: { id: 'space-a' } as { id: string } | null,
  harnesses: [] as HarnessBannerHarness[],
  locations: [] as HarnessBannerLocation[],
  offlineToast:
    vi.fn<(spaceID: string | undefined, offline: HarnessOfflineIssue | undefined) => void>(),
}))

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ status: state.status }),
}))

vi.mock('@/features/spaces/active-space', () => ({
  resolveActiveSpace: () => state.space,
}))

vi.mock('@/features/projects/project-locations', () => ({
  spaceLocations: () => state.locations,
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  useSpaces: () => ({ isSuccess: true, data: state.space ? [state.space] : [] }),
  useArchivedSpaces: () => ({ data: [] }),
  useHarnesses: () => ({ isSuccess: true, data: state.harnesses }),
}))

vi.mock('@/lib/storage', () => ({
  readLastSpace: () => null,
}))

vi.mock('./harness-offline-toast.ts', () => ({
  useHarnessOfflineToast: (
    spaceID: string | undefined,
    offline: HarnessOfflineIssue | undefined
  ) => {
    state.offlineToast(spaceID, offline)
  },
}))

function renderBanner(): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <HarnessBanner />
    </MemoryRouter>
  )
}

beforeEach(() => {
  state.status = 'connected'
  state.space = { id: 'space-a' }
  state.harnesses = []
  state.locations = []
  state.offlineToast.mockReset()
})

describe('HarnessBanner', () => {
  it('shows no fixed bar for an offline adapter and hands the diagnosis to the toast', () => {
    state.harnesses = [
      {
        harnessID: 'harness-a',
        label: 'OpenCode',
        kind: 'opencode',
        hostID: 'host-a',
        host: { hostname: 'Build box' },
        online: false,
      },
    ]
    state.locations = [
      {
        harnessID: 'harness-a',
        harnessLabel: 'OpenCode',
        hostID: 'host-a',
        online: false,
        linked: true,
      },
    ]

    expect(renderBanner()).toBe('')
    expect(state.offlineToast).toHaveBeenCalledWith(
      'space-a',
      expect.objectContaining({ detail: 'Build box is offline.' })
    )
  })

  it('keeps the unreachable and outdated bars without reviving the offline bar', () => {
    state.harnesses = [
      {
        harnessID: 'harness-a',
        label: 'OpenCode',
        kind: 'opencode',
        hostID: 'host-a',
        host: { hostname: 'Build box' },
        online: false,
        outdated: true,
      },
      {
        harnessID: 'harness-b',
        label: 'Pi',
        kind: 'pi',
        hostID: 'host-b',
        host: { hostname: 'Laptop' },
        online: true,
        harnessReachable: false,
      },
    ]
    state.locations = [
      {
        harnessID: 'harness-a',
        harnessLabel: 'OpenCode',
        hostID: 'host-a',
        online: false,
        linked: true,
      },
      {
        harnessID: 'harness-b',
        harnessLabel: 'Pi',
        hostID: 'host-b',
        online: true,
        linked: true,
      },
    ]

    const html = renderBanner()
    expect(html).toContain('Harness unreachable.')
    expect(html).toContain('Adapter outdated.')
    expect(html).not.toContain('Harness unavailable.')
    expect(state.offlineToast).toHaveBeenCalledWith(
      'space-a',
      expect.objectContaining({ detail: 'Build box is offline.' })
    )
  })

  it('keeps lifecycle Offline quiet and notifies lifecycle errors even when muted', () => {
    state.harnesses = [
      {
        harnessID: 'offline',
        label: 'OpenCode',
        kind: 'opencode',
        hostID: 'host-a',
        online: false,
        lifecycle: {
          state: 'offline',
          desired: 'stopped',
          since: '2026-12-06T00:00:00.000Z',
        },
      },
    ]
    state.locations = [
      {
        harnessID: 'offline',
        harnessLabel: 'OpenCode',
        hostID: 'host-a',
        online: false,
        linked: true,
      },
    ]
    expect(renderBanner()).toBe('')
    expect(state.offlineToast).toHaveBeenCalledWith('space-a', undefined)
    state.offlineToast.mockReset()

    state.harnesses = [
      {
        harnessID: 'error',
        label: 'Pi',
        kind: 'pi',
        hostID: 'host-b',
        online: false,
        notifyWhenOffline: false,
        lifecycle: {
          state: 'error',
          desired: 'running',
          reason: 'start_failed',
          since: '2026-12-06T00:00:00.000Z',
        },
      },
    ]
    state.locations = [
      {
        harnessID: 'error',
        harnessLabel: 'Pi',
        hostID: 'host-b',
        online: false,
        linked: true,
      },
    ]
    expect(renderBanner()).toBe('')
    expect(state.offlineToast).toHaveBeenCalledWith(
      'space-a',
      expect.objectContaining({
        detail: 'Pi adapter error: The start command failed.',
      })
    )
  })

  it('passes no diagnosis while disconnected or before the queries settle', () => {
    state.status = 'reconnecting'
    state.harnesses = [
      {
        harnessID: 'harness-a',
        label: 'OpenCode',
        kind: 'opencode',
        hostID: 'host-a',
        online: false,
      },
    ]
    state.locations = [
      {
        harnessID: 'harness-a',
        harnessLabel: 'OpenCode',
        hostID: 'host-a',
        online: false,
        linked: true,
      },
    ]

    expect(renderBanner()).toBe('')
    expect(state.offlineToast).toHaveBeenCalledWith('space-a', undefined)
  })
})
