import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { PeekProvider } from '../../lib/peek-context.tsx'
import type { PanelThreadsState } from '../../lib/use-panel-threads.ts'
import { ThreadsView } from './threads.tsx'

const mock = vi.hoisted(() => ({ state: {} as Partial<PanelThreadsState> }))

vi.mock('../../lib/use-panel-threads.ts', () => ({
  usePanelThreads: () => ({ loading: false, refreshing: false, refresh: vi.fn(), ...mock.state }),
}))

function render(state: Partial<PanelThreadsState>): string {
  mock.state = state
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <ThreadsView active now={0} />
    </PeekProvider>
  )
}

describe('ThreadsView', () => {
  it('does not report missing harnesses while loading', () => {
    const html = render({ loading: true })

    expect(html).toContain('aria-label="Loading threads"')
    expect(html).not.toContain('No harness is paired')
  })

  it('explains an empty hub once', () => {
    const html = render({
      data: {
        harnesses: [],
        threads: [],
        truncated: false,
      } as unknown as PanelThreadsState['data'],
    })

    expect(html.match(/No harness is paired/g)).toHaveLength(1)
  })

  it('says when the first read failed', () => {
    const html = render({ error: 'The hub did not answer' })

    expect(html).toContain('The hub did not answer')
    expect(html).toContain('Threads could not be loaded.')
    expect(html).not.toContain('Loading threads')
  })
})
