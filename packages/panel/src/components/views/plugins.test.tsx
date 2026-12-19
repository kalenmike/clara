import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PanelControls, PanelSnapshot } from '@clara/shared-types'
import { PeekProvider } from '../../lib/peek-context.tsx'
import { PluginsView } from './plugins.tsx'

function controls(withCases = true): PanelControls {
  return {
    stopped: false,
    features: [],
    monitoring: { enabled: false },
    sync: { enabled: true, intervalMs: 30_000 },
    orchestration: {
      desired: true,
      effective: true,
      state: 'local',
      url: 'http://127.0.0.1:8792',
    },
    history: { enabled: true, archiveSealDays: 14, retentionDays: 30 },
    routing: { workspace: '/tmp/workspace', scopes: [] },
    ...(withCases
      ? {
          cases: {
            enabled: false,
            target: 'thread' as const,
            adapterId: '',
            provider: '',
            model: '',
            userTurnThreshold: 3,
            assistantMessageInterval: 6,
          },
        }
      : {}),
  }
}

function snapshot(withCases = true): PanelSnapshot {
  return {
    harnesses: [],
    controls: controls(withCases),
  } as unknown as PanelSnapshot
}

function render(withCases = true): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <PluginsView
        snapshot={snapshot(withCases)}
        now={Date.parse('2026-12-31T00:00:00.000Z')}
        onChanged={() => undefined}
      />
    </PeekProvider>
  )
}

describe('PluginsView', () => {
  it('renders orchestration with embedded routing, cases, and retained history', () => {
    const html = render()

    expect(html).toContain('id="plugins-title"')
    expect(html).toContain('Extensions')
    expect(html).toContain('Plugins')
    expect(html).toContain('Orchestration')
    expect(html).toContain('Engine routing')
    expect(html).toContain('Case management')
    expect(html).toContain('Retained thread history')
  })

  it('omits case management when the hub does not expose it', () => {
    const html = render(false)

    expect(html).toContain('Orchestration')
    expect(html).not.toContain('Case management')
    expect(html).toContain('Retained thread history')
  })
})
