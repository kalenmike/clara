import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type {
  PanelHarness,
  PanelOrchestrationControl,
  PanelRoutingControl,
} from '@clara/shared-types'
import { PeekProvider } from '../lib/peek-context.tsx'
import { OrchestrationCard } from './orchestration-card.tsx'

const ROUTING: PanelRoutingControl = {
  workspace: '/tmp/workspace',
  scopes: [
    {
      scopeType: 'workspace',
      scopeId: '/tmp/workspace',
      adapter: 'opencode',
      provider: 'openai',
      model: 'gpt-5',
      updatedAt: '2026-12-31T00:00:00.000Z',
    },
  ],
}

const HARNESSES: PanelHarness[] = [
  {
    id: 'harness-1',
    harnessId: 'harness-1',
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'local',
    online: true,
    requiredProtocolVersion: 1,
    outdated: false,
  } as PanelHarness,
]

function orchestration(effective: boolean): PanelOrchestrationControl {
  return {
    desired: effective,
    effective,
    state: effective ? 'local' : 'stopped',
    url: 'http://127.0.0.1:8792',
  }
}

function render(effective: boolean, routing: PanelRoutingControl | null = ROUTING): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <OrchestrationCard
        orchestration={orchestration(effective)}
        routing={routing ?? undefined}
        harnesses={HARNESSES}
        onChanged={() => undefined}
      />
    </PeekProvider>
  )
}

describe('OrchestrationCard engine routing', () => {
  it('does not mount routing when orchestration is off', () => {
    const html = render(false)

    expect(html).toContain('Orchestration')
    expect(html).not.toContain('Engine routing')
    expect(html).not.toContain('Default adapter, provider, and model for orchestrated runs')
    expect(html).not.toContain('Clear workspace defaults')
    expect(html).not.toContain('Scoped overrides')
  })

  it('does not render routing when the hub does not expose it', () => {
    const html = render(true, null)

    expect(html).toContain('Orchestration')
    expect(html).not.toContain('Engine routing')
  })

  it('renders routing as an embedded subsection when orchestration is on', () => {
    const html = render(true)

    expect(html).toContain('Engine routing')
    expect(html).toContain('Default adapter, provider, and model for orchestrated runs')
    expect(html).toContain('Default set')
    expect(html).toContain('Clear workspace defaults')
    expect(html).toContain('Scoped overrides')
    expect(html).toContain('Workspace:')
  })

  it('does not nest another card inside the orchestration card', () => {
    const html = render(true)

    expect(html.match(/<section/g)).toHaveLength(1)
    expect(html).toContain('role="group" aria-label="Engine routing"')
  })
})
