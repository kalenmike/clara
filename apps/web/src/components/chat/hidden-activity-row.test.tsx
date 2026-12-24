import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HiddenActivityRow } from '@/components/chat/hidden-activity-row'
import { summarizeSteps } from '@/features/chat/usage-summary'

describe('HiddenActivityRow', () => {
  it('shows the live usage below the dots without the thinking part', () => {
    const html = renderToStaticMarkup(
      <HiddenActivityRow
        usageSummary={{
          chars: 812,
          input: 1_800,
          cacheRead: 0,
          output: 720,
          cost: 0.007,
          costEstimated: false,
          tools: 3,
          turns: 3,
          hasTokens: true,
        }}
      />
    )

    expect(html).toContain('>1.8K in · 720 out · $0.0070 · 3 tools · 3 turns<')
    expect(html.indexOf('1.8K in')).toBeGreaterThan(html.lastIndexOf('clara-typing-dot'))
  })

  it('shows only the dots before a step reports usage', () => {
    const html = renderToStaticMarkup(
      <HiddenActivityRow usageSummary={{ ...summarizeSteps([]), chars: 40, turns: 1 }} />
    )

    expect(html).toContain('clara-typing-dot')
    expect(html).not.toContain('turn<')
  })
})
