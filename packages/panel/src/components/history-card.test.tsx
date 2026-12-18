import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PeekProvider } from '../lib/peek-context.tsx'
import { HistoryCard } from './history-card.tsx'

function render(enabled: boolean): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <HistoryCard history={{ enabled }} onChanged={() => undefined} />
    </PeekProvider>
  )
}

describe('HistoryCard', () => {
  it('defaults off and explains what enabling records', () => {
    const html = render(false)

    expect(html).toContain('Retained thread history')
    expect(html).toContain('>Off<')
    expect(html).toContain('aria-label="Retained thread history: off"')
    expect(html).toContain('records thread transcripts locally')
    expect(html).toContain('transcript reads come from')
  })

  it('shows the enabled state from the snapshot', () => {
    const html = render(true)

    expect(html).toContain('>On<')
    expect(html).toContain('aria-label="Retained thread history: on"')
    expect(html).toContain('aria-checked="true"')
  })
})
