import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraArtifact, ClaraThread } from '@clara/api-contract'
import { ArtifactsPanel } from '@/components/layout/artifacts-panel'

const state = vi.hoisted(() => ({
  supported: true,
  query: {} as Record<string, unknown>,
}))

vi.mock('@/features/files/use-artifacts', () => ({
  useArtifacts: () => state,
  useArtifactActions: () => ({}),
}))

const PLAN: ClaraArtifact = {
  id: 'a1',
  name: 'plan.md',
  path: '/home/me/.claude/plans/plan.md',
  mime: 'text/markdown',
  size: 10,
  modified: Date.now(),
}

const render = () =>
  renderToStaticMarkup(
    <ArtifactsPanel thread={{ id: 't1' } as ClaraThread} selectedID="a1" onOpen={() => {}} />
  )

describe('ArtifactsPanel', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: { getItem: () => null } })
    state.supported = true
    state.query = { data: { data: [PLAN] }, isError: false, isPending: false }
  })
  afterEach(() => vi.unstubAllGlobals())

  it('lists each file with its folder and marks the open one', () => {
    const html = render()
    expect(html).toContain('plan.md')
    expect(html).toContain('~/.claude/plans')
    expect(html).toContain('aria-current="true"')
    expect(html).toContain('Actions for plan.md')
  })

  it('is absent when the adapter cannot find artifacts', () => {
    state.supported = false
    expect(render()).toBe('')
  })

  it('says when there are none, and offers Retry after a failure', () => {
    state.query = { data: { data: [] }, isError: false, isPending: false }
    expect(render()).toContain('No artifacts yet')
    state.query = { isError: true, isPending: false, error: new Error('Harness offline') }
    expect(render()).toContain('Harness offline')
    expect(render()).toContain('Retry')
  })
})
