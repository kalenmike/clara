import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PanelCasesControl } from '@clara/shared-types'
import { PeekProvider } from '../lib/peek-context.tsx'
import { CaseSettingsCard } from './case-settings-card.tsx'

function render(enabled: boolean): string {
  const cases: PanelCasesControl = {
    enabled,
    target: 'thread',
    adapterId: '',
    provider: '',
    model: '',
    userTurnThreshold: 3,
    assistantMessageInterval: 6,
    minSummaryIntervalMs: 120_000,
    warning: 'The configured summarizer target failed.',
  }

  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <CaseSettingsCard cases={cases} harnesses={[]} onChanged={() => undefined} />
    </PeekProvider>
  )
}

describe('CaseSettingsCard', () => {
  it('hides configuration and warnings while case management is off', () => {
    const html = render(false)

    expect(html).toContain('Case management')
    expect(html).toContain('>Off<')
    expect(html).toContain('aria-label="Case management: off"')
    expect(html).not.toContain('Summarizer target')
    expect(html).not.toContain('User turns')
    expect(html).not.toContain('Assistant messages')
    expect(html).not.toContain('Minimum gap (seconds)')
    expect(html).not.toContain('Summaries are paused')
    expect(html).not.toContain('>Save<')
  })

  it('shows configuration, warnings, and save controls while on', () => {
    const html = render(true)

    expect(html).toContain('>On<')
    expect(html).toContain('aria-label="Case management: on"')
    expect(html).toContain('Summarizer target')
    expect(html).toContain('User turns')
    expect(html).toContain('Assistant messages')
    expect(html).toContain('Minimum gap (seconds)')
    expect(html).toContain('Summaries are paused')
    expect(html).toContain('>Save<')
  })
})
