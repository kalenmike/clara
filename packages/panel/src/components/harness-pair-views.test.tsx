import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AdapterInstallOffer } from '@clara/shared-types'
import type { HarnessPairingFlow } from '../lib/use-harness-pairing.ts'
import { HarnessPairContent, HarnessPairFooter } from './harness-pair-views.tsx'

function offer(): AdapterInstallOffer {
  return {
    pairing: {
      id: 'pair-1',
      kind: 'opencode',
      label: 'OpenCode',
      code: 'code-1',
      transport: 'forward',
      wsUrl: 'ws://127.0.0.1:8788',
      room: 'room-1',
      fingerprint: 'fp-1',
      expiresAt: '2026-01-01T00:05:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    manifest: {
      schemaVersion: 1,
      harness: 'opencode',
      version: '0.1.0',
      install: 'https://example.test/install.sh',
      installSha256: 'a'.repeat(64),
      artifacts: {},
    },
    deepLink: 'clara://adapter?code=code-1',
  }
}

function flow(overrides: Partial<HarnessPairingFlow> = {}): HarnessPairingFlow {
  return {
    guided: false,
    detected: [],
    kind: '',
    targetOptions: [
      {
        id: 'local-host',
        group: 'local',
        kind: 'local-host',
        label: 'Hub machine',
      },
      {
        id: 'byo',
        group: 'remote',
        kind: 'byo',
        label: 'BYO Network (You set it up)',
      },
      {
        id: 'ssh-device:build',
        group: 'remote',
        kind: 'ssh-device',
        label: 'build',
        description: 'SSH host · SSH build',
        alias: 'build',
        hostname: 'build.example',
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
    forwardPort: '',
    opencodeUrl: '',
    binaryPath: '',
    setKind: () => undefined,
    setTargetId: () => undefined,
    setConnectionMode: () => undefined,
    setSshHostname: () => undefined,
    setSshUser: () => undefined,
    setSshPort: () => undefined,
    setForwardPort: () => undefined,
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
  it('lists harnesses found on the hub machine first', () => {
    const html = render(flow({ detected: ['pi'] }))
    expect(html).toContain('Found on the hub machine')
    expect(html.indexOf('>Pi<')).toBeLessThan(html.indexOf('>OpenCode<'))
  })

  it('keeps other targets in Advanced during guided setup', () => {
    const target = flow().targetOptions[0]!
    const guided = flow({ guided: true, targetId: target.id, target })
    const targetText = 'Choose the machine you are connecting the hub to'
    const html = render(guided)
    expect(html.indexOf(targetText)).toBeGreaterThan(html.indexOf('>Advanced<'))
    // Without a hub-side installer there is no default, so the choice stays visible.
    const manual = render({ ...guided, installAvailable: false })
    expect(manual.indexOf(targetText)).toBeLessThan(manual.indexOf('>Advanced<'))
  })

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
    expect(html).toContain('OpenCode binary path')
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

  it('offers install without an adapter host and names SSH installs via SSH', () => {
    const target = flow().targetOptions.find((option) => option.kind === 'ssh-device')!
    const currentOffer = offer()
    const html = render(
      flow({
        kind: 'opencode',
        target,
        targetId: target.id,
        step: 2,
        offer: currentOffer,
        pairing: currentOffer.pairing,
        autoInstall: true,
        canInstall: true,
        connectionMode: 'forward',
        connectionModes: ['relay', 'forward'],
      })
    )
    expect(html).toContain('Install via SSH')
    expect(html).not.toContain('on this computer')
    expect(html).not.toContain('Open in Clara Desktop')
  })

  it('names the hub machine for local installs and Docker for containers', () => {
    const localTarget = flow().targetOptions.find((option) => option.kind === 'local-host')!
    const localOffer = offer()
    const localHtml = render(
      flow({
        kind: 'opencode',
        target: localTarget,
        targetId: localTarget.id,
        step: 2,
        offer: localOffer,
        pairing: localOffer.pairing,
        autoInstall: true,
        canInstall: true,
      })
    )
    expect(localHtml).toContain('Install on the hub machine')

    const containerTarget = {
      id: 'container:dev',
      group: 'local' as const,
      kind: 'container' as const,
      label: 'dev',
      container: 'dev',
    }
    const containerOffer = offer()
    const containerHtml = render(
      flow({
        kind: 'opencode',
        targetOptions: [containerTarget, ...flow().targetOptions],
        target: containerTarget,
        targetId: containerTarget.id,
        step: 2,
        offer: containerOffer,
        pairing: containerOffer.pairing,
        autoInstall: true,
        canInstall: true,
      })
    )
    expect(containerHtml).toContain('Install in Docker')
  })

  it('shows target availability notices and the forward remote port field', () => {
    const target = flow().targetOptions.find((option) => option.kind === 'ssh-manual')!
    const html = render(
      flow({
        kind: 'opencode',
        target,
        targetId: target.id,
        connectionMode: 'forward',
        connectionModes: ['relay', 'forward'],
        forwardPort: '70000',
        targetsError: 'offline',
        sshError: 'no ssh config',
        dockerError: 'Docker is not running',
      })
    )
    expect(html).toContain('Install targets could not be listed: offline')
    expect(html).toContain('SSH targets are unavailable: no ssh config')
    expect(html).toContain('Docker targets are unavailable: Docker is not running')
    expect(html).toContain('Remote port')
    expect(html).toContain('placeholder="8788"')
    expect(html).toContain('The remote port must be between 1 and 65535.')
  })
})

function HarnessPairFooterStatic(value: HarnessPairingFlow): string {
  return renderToStaticMarkup(<HarnessPairFooter flow={value} />)
}
