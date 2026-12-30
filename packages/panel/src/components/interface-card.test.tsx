import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PeekProvider } from '../lib/peek-context.tsx'
import { InterfaceCard } from './interface-card.tsx'

describe('InterfaceCard', () => {
  it('shows installed metadata and the exact CLI hint when host actions are unavailable', () => {
    const hint = 'clara interfaces desktop install --registry official --version 1.2.3'
    const html = renderToStaticMarkup(
      <PeekProvider secrets={[]}>
        <InterfaceCard
          kind="desktop"
          status={{
            kind: 'desktop',
            installed: true,
            version: '1.2.3',
            platform: 'linux-x64',
            path: '/opt/clara/desktop',
            installedAt: '2026-12-20T00:00:00.000Z',
            registryId: 'official',
            registryUrl: 'https://official.example/v1',
          }}
          failure={{
            kind: 'desktop',
            action: 'install',
            message: 'Host service controls are unavailable on this hub',
            code: 'host_actions_unavailable',
            status: 503,
            hint,
          }}
          onMutate={async () => true}
        />
      </PeekProvider>
    )

    expect(html).toContain('Clara Desktop')
    expect(html).toContain('linux-x64')
    expect(html).toContain('/opt/clara/desktop')
    expect(html).toContain('official · https://official.example/v1')
    expect(html).toContain('Host service controls are unavailable on this hub')
    expect(html).toContain('Run this command on the hub host instead:')
    expect(html).toContain('Upgrade')
    expect(html).toContain('Uninstall')
    expect(html).toContain('Reinstall with these options')
    expect(html).toContain(hint)
  })

  it('offers only install, with its command, when nothing is installed', () => {
    const html = renderToStaticMarkup(
      <PeekProvider secrets={[]}>
        <InterfaceCard
          kind="tui"
          status={{ kind: 'tui', installed: false }}
          onMutate={async () => true}
        />
      </PeekProvider>
    )

    expect(html).toContain('Not installed')
    expect(html).toContain('clara interfaces tui install')
    expect(html).not.toContain('Upgrade')
    expect(html).not.toContain('Provenance')
  })
})
