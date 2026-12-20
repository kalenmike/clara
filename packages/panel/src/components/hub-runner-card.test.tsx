import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PeekProvider } from '../lib/peek-context.tsx'
import { HubRunnerCard } from './hub-runner-card.tsx'

describe('HubRunnerCard', () => {
  it('renders the hub runner card before status loads', () => {
    const html = renderToStaticMarkup(
      <PeekProvider secrets={[]}>
        <HubRunnerCard
          active={false}
          now={Date.parse('2026-12-20T00:00:00.000Z')}
          onChanged={() => undefined}
        />
      </PeekProvider>
    )

    expect(html).toContain('Hub runner')
    expect(html).toContain('Device script runner shared by the hub and adapters on this machine')
  })
})
