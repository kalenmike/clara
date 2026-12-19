import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PeekProvider } from '../lib/peek-context.tsx'
import { HistoryCard } from './history-card.tsx'

function render(enabled: boolean, policy?: { archiveSealDays: number; retentionDays: number }) {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <HistoryCard
        history={{ enabled }}
        {...(policy ? { policy } : {})}
        onChanged={() => undefined}
      />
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
    expect(html).not.toContain('Seal archived after (days)')
    expect(html).not.toContain('Retain history for (days)')
    expect(html).not.toContain('Save policy')
    expect(html).not.toContain('Clear all saved history')
  })

  it('shows the enabled state from the snapshot', () => {
    const html = render(true)

    expect(html).toContain('>On<')
    expect(html).toContain('aria-label="Retained thread history: on"')
    expect(html).toContain('aria-checked="true"')
  })

  it('keeps archive-sealing, retention, and clear controls in settings', () => {
    const html = render(true, { archiveSealDays: 14, retentionDays: 30 })

    expect(html).toContain('Seal archived after (days)')
    expect(html).toContain('Retain history for (days)')
    expect(html).toContain('value="14"')
    expect(html).toContain('value="30"')
    expect(html).toContain('Save policy')
    expect(html).toContain('Clear all saved history')
  })
})
