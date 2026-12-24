import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { ModePill } from './mode-pill'

function thread(planAvailable = true): ClaraThread {
  return {
    id: 'thread-1',
    harnessProjectID: 'project',
    mode: {
      kind: 'act',
      label: 'Act',
      optionID: 'build',
      planAvailable,
    },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/repo' },
  }
}

describe('ModePill', () => {
  it('shows the current mode and stages the next one on click', () => {
    const onCycleMode = vi.fn()
    const html = renderToStaticMarkup(<ModePill thread={thread()} onCycleMode={onCycleMode} />)

    expect(html).toContain('Act')
    expect(html).toContain('Thread mode: Act')
    expect(html).toContain('data-variant="ghost"')
    expect(html).toContain('text-primary/80')
  })

  it('shows a staged custom label with a pending mark', () => {
    const html = renderToStaticMarkup(
      <ModePill
        thread={thread()}
        stagedMode={{ optionID: 'auto', label: 'Auto' }}
        onCycleMode={() => undefined}
      />
    )

    expect(html).toContain('Auto')
    expect(html).toContain('bg-primary')
  })

  it('keeps its accessible name when the label is hidden on phones', () => {
    const html = renderToStaticMarkup(
      <ModePill thread={thread()} compact onCycleMode={() => undefined} />
    )

    expect(html).toContain('max-sm:sr-only')
    expect(html).toContain('Thread mode: Act')
  })

  it('stays visible and locked when Plan is unavailable', () => {
    const html = renderToStaticMarkup(
      <ModePill thread={thread(false)} onCycleMode={() => undefined} />
    )

    expect(html).toContain('Act')
    expect(html).toContain('Plan unavailable')
    expect(html).toContain('cursor-not-allowed')
  })
})
