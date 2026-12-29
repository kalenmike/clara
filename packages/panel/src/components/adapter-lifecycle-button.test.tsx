import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PanelHarness, PanelSshLink } from '@clara/shared-types'
import { AdapterLifecycleButton, type AdapterForward } from './adapter-lifecycle-button.tsx'

function harness(overrides: Partial<PanelHarness> = {}): PanelHarness {
  return {
    id: 'one',
    harnessId: 'one',
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'local',
    online: true,
    requiredProtocolVersion: 2,
    outdated: false,
    credentialConfigured: true,
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  }
}

function forward(overrides: Partial<AdapterForward['adapter']> = {}): AdapterForward {
  const link: PanelSshLink = {
    id: 'link-1',
    name: 'Build host',
    alias: 'build-box',
    remotePort: 8788,
    desired: 'down',
    state: 'stopped',
    reachable: false,
    adapters: [],
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  }
  return {
    link,
    adapter: {
      harnessId: 'one',
      kind: 'opencode',
      label: 'OpenCode',
      state: 'stopped',
      online: false,
      ...overrides,
    },
  }
}

function render(props: Partial<Parameters<typeof AdapterLifecycleButton>[0]> = {}): string {
  return renderToStaticMarkup(
    <AdapterLifecycleButton
      harness={harness()}
      name="OpenCode"
      onStart={() => undefined}
      onStop={() => undefined}
      onLocalStart={() => undefined}
      onLocalStop={() => undefined}
      {...props}
    />
  )
}

function buttonTag(html: string, label: string): string {
  return html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? ''
}

function isDisabled(tag: string): boolean {
  return /\sdisabled(?:=""|\s|>)/.test(tag)
}

describe('AdapterLifecycleButton', () => {
  it('renders an enabled local Stop when the hub adapter is online', () => {
    const html = render({ harness: harness({ online: true }), local: true })
    expect(isDisabled(buttonTag(html, 'Stop OpenCode'))).toBe(false)
    expect(html).toContain('title="Stop this adapter on the hub machine."')
    expect(html).not.toContain('clara adapters')
  })

  it('renders an enabled local Start when the hub adapter is offline', () => {
    const html = render({ harness: harness({ online: false }), local: true })
    expect(isDisabled(buttonTag(html, 'Start OpenCode'))).toBe(false)
    expect(html).toContain('title="Start this adapter on the hub machine."')
    expect(html).not.toContain('clara adapters')
  })

  it('shows local pending progress and disables while another action runs', () => {
    expect(render({ local: true, localPending: 'adapter:start:one' })).toContain('Starting…')
    expect(render({ local: true, localPending: 'adapter:stop:one' })).toContain('Stopping…')
    const busy = render({ local: true, localPending: 'adapter:start:other' })
    expect(isDisabled(buttonTag(busy, 'Stop OpenCode'))).toBe(true)
  })

  it('keeps the forward controls when a forward exists', () => {
    const html = render({
      harness: harness({ online: false }),
      local: true,
      forward: forward(),
    })
    expect(isDisabled(buttonTag(html, 'Start OpenCode'))).toBe(false)
    expect(html).toContain('Start the reverse forward, then start this adapter.')
    expect(html).not.toContain('Start this adapter on the hub machine.')
  })

  it('keeps the disabled CLI hint for remote adapters without a forward', () => {
    const html = render({ harness: harness({ online: false }) })
    expect(html).toContain('Run &quot;clara adapters start opencode&quot;')
    const startButton = html.match(/<button[^>]*>Start<\/button>/)?.[0] ?? ''
    expect(isDisabled(startButton)).toBe(true)
  })
})
