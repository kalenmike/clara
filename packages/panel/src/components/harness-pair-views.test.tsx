import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HarnessPairingFlow } from '../lib/use-harness-pairing.ts'
import { HarnessPairContent, HarnessPairFooter } from './harness-pair-views.tsx'

function flow(overrides: Partial<HarnessPairingFlow> = {}): HarnessPairingFlow {
  return {
    kind: '',
    targetOptions: [
      {
        id: 'local-host',
        group: 'local',
        kind: 'local-host',
        label: 'This machine',
      },
      {
        id: 'byo',
        group: 'remote',
        kind: 'byo',
        label: 'BYO Network (You set it up)',
      },
      {
        id: 'ssh-manual',
        group: 'remote',
        kind: 'ssh-manual',
        label: 'SSH - Enter manually',
      },
    ],
    targetId: '',
    transport: 'relay',
    connectionMode: 'relay',
    connectionModes: ['relay'],
    expired: false,
    imported: false,
    step: 1,
    infoLoading: false,
    installAvailable: true,
    registryCandidates: [],
    autoInstall: false,
    canContinue: false,
    canInstall: false,
    adapterHost: true,
    directCandidates: [],
    directImplicit: false,
    showWebSocket: false,
    wsChoice: '',
    wsHost: '',
    wsPort: '',
    wsUrl: '',
    defaultWsPort: 8788,
    manualWebSocket: false,
    containers: [],
    sshLinks: [],
    sshHostname: '',
    sshUser: '',
    sshPort: '',
    opencodeUrl: '',
    binaryPath: '',
    setKind: () => undefined,
    setTargetId: () => undefined,
    setConnectionMode: () => undefined,
    setSshHostname: () => undefined,
    setSshUser: () => undefined,
    setSshPort: () => undefined,
    setOpencodeUrl: () => undefined,
    setBinaryPath: () => undefined,
    setWsChoice: () => undefined,
    setWsHost: () => undefined,
    setWsPort: () => undefined,
    refreshInfo: async () => undefined,
    begin: async () => undefined,
    install: async () => undefined,
    cancelInstall: async () => undefined,
    close: async () => undefined,
    startOver: async () => undefined,
    reportError: () => undefined,
    ...overrides,
  }
}

function render(value: HarnessPairingFlow): string {
  return renderToStaticMarkup(<HarnessPairContent flow={value} now={0} />)
}

describe('harness pairing wizard', () => {
  it('starts with no harness or target selected and no legacy warnings', () => {
    const value = flow()
    const html = render(value)
    expect(html).toContain('OpenCode')
    expect(html).toContain('Claude Code')
    expect(html).toContain('Pi')
    expect(html).toContain('Choose the agent harness that runs on the target machine')
    expect(html).toContain('Choose the machine you are connecting the hub to')
    expect(html).not.toContain('Choose the harness that runs on the target machine.')
    expect(html).toContain('Local')
    expect(html).toContain('Remote')
    expect(html).toContain('BYO Network (You set it up)')
    expect(html).not.toContain('Registry source')
    expect(html).not.toContain('The adapter will connect through the relay')
    expect(html).not.toContain('No SSH host links')
    expect(html).not.toContain('Connection mode')
    expect(HarnessPairFooterStatic(value)).toContain('disabled')
  })

  it('shows the SSH-specific modes, URL control, and OpenCode configuration', () => {
    const target = flow().targetOptions.find((option) => option.kind === 'ssh-manual')!
    const html = render(
      flow({
        kind: 'opencode',
        target,
        targetId: target.id,
        connectionModes: ['relay', 'direct', 'forward'],
        connectionMode: 'direct',
        directCandidates: [
          {
            scope: 'lan',
            host: '192.168.1.20',
            url: 'ws://192.168.1.20:8788/ws',
          },
        ],
        showWebSocket: true,
        wsUrl: 'ws://192.168.1.20:8788/ws',
      })
    )
    expect(html).toContain('SSH reverse forward')
    expect(html).toContain('WebSocket URL')
    expect(html).toContain('Enter manually')
    expect(html).toContain('SSH connection')
    expect(html).toContain('OpenCode URL')
    expect(html).toContain('(default)')
    expect(html).not.toContain('Set this when the installer cannot discover OpenCode')
    expect(html).not.toContain('Claude Code binary path')
    expect(html).not.toContain('Pi binary path')
    expect(html.indexOf('SSH connection')).toBeLessThan(html.indexOf('Advanced'))
    expect(html.indexOf('Advanced')).toBeLessThan(html.indexOf('Connection mode'))
    expect(html.indexOf('Connection mode')).toBeLessThan(html.indexOf('WebSocket URL'))
    expect(html.indexOf('WebSocket URL')).toBeLessThan(html.indexOf('Harness Configuration'))
  })

  it('shows every connection mode for manual SSH while the host fields are blank', () => {
    const target = flow().targetOptions.find((option) => option.kind === 'ssh-manual')!
    const html = render(
      flow({
        kind: 'opencode',
        target,
        targetId: target.id,
        connectionModes: ['relay', 'direct', 'forward'],
        connectionMode: 'relay',
      })
    )
    expect(html).toContain('SSH connection')
    expect(html).toContain('Relay')
    expect(html).toContain('Direct')
    expect(html).toContain('SSH reverse forward')
  })

  it('hides the URL for implicit loopback and shows Pi configuration', () => {
    const target = flow().targetOptions.find((option) => option.kind === 'local-host')!
    const html = render(
      flow({
        kind: 'pi',
        target,
        targetId: target.id,
        connectionModes: ['relay', 'direct'],
        connectionMode: 'direct',
        directImplicit: true,
      })
    )
    expect(html).not.toContain('WebSocket URL')
    expect(html).not.toContain('SSH reverse forward')
    expect(html).toContain('Pi binary path')
  })

  it('shows a configurable binary path for Claude Code', () => {
    const target = flow().targetOptions.find((option) => option.kind === 'local-host')!
    const html = render(
      flow({
        kind: 'claude',
        target,
        targetId: target.id,
        connectionModes: ['relay', 'direct'],
      })
    )
    expect(html).toContain('Claude Code binary path')
    expect(html).not.toContain('OpenCode URL')
    expect(html).not.toContain('Pi binary path')
  })
})

function HarnessPairFooterStatic(value: HarnessPairingFlow): string {
  return renderToStaticMarkup(<HarnessPairFooter flow={value} />)
}
