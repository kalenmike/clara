import { describe, expect, it } from 'vitest'
import type { PanelHarness, PanelInstallDockerContainer, PanelSshLink } from '@clara/shared-types'
import {
  availableConnectionModes,
  buildDirectSocketUrl,
  defaultHarnessConnectionMode,
  directAddressCandidates,
  findHarnessPairingConnection,
  harnessBinaryConfig,
  harnessConnectionMethod,
  harnessConnectionTransport,
  harnessPairingTransportLabel,
  harnessTargetOptions,
  implicitLoopbackDirect,
  isLoopbackSocketUrl,
  isPairingRegistered,
  type HarnessTargetChoice,
} from './harness-pairing.ts'

function harness(overrides: Partial<PanelHarness> = {}): PanelHarness {
  return {
    id: 'harness-1',
    harnessId: 'native-1',
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'relay',
    online: true,
    requiredProtocolVersion: 2,
    outdated: false,
    credentialConfigured: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function target(kind: HarnessTargetChoice['kind']): HarnessTargetChoice {
  return {
    id: kind,
    group: kind === 'local-host' || kind === 'container' ? 'local' : 'remote',
    kind,
    label: kind,
  }
}

function container(
  overrides: Partial<PanelInstallDockerContainer> = {}
): PanelInstallDockerContainer {
  return { id: 'c1', name: 'dev', image: 'node:22', state: 'running', ...overrides }
}

function link(overrides: Partial<PanelSshLink> = {}): PanelSshLink {
  return {
    id: 'link-1',
    name: 'build box',
    alias: 'build',
    remotePort: 8788,
    desired: 'down',
    state: 'stopped',
    reachable: false,
    adapters: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('findHarnessPairingConnection', () => {
  it('matches a harness seen after the code was issued', () => {
    const pairing = { kind: 'opencode', createdAt: '2026-01-01T00:00:00.000Z' }
    expect(
      findHarnessPairingConnection(pairing, [harness({ lastSeenAt: '2026-01-01T00:00:01.000Z' })])
        ?.id
    ).toBe('harness-1')
  })

  it('ignores an older connection and a different kind', () => {
    const pairing = { kind: 'opencode', createdAt: '2026-01-02T00:00:00.000Z' }
    expect(
      findHarnessPairingConnection(pairing, [harness({ lastSeenAt: '2026-01-01T00:00:00.000Z' })])
    ).toBeUndefined()
    expect(isPairingRegistered(pairing, [harness({ kind: 'claude' })])).toBe(false)
  })
})

describe('harness targets', () => {
  it('offers hub local targets only when installs are available', () => {
    const withoutInstall = harnessTargetOptions({
      hasInstall: false,
      containers: [],
      deviceSshHosts: [{ alias: 'build', hostname: 'build.example' }],
      sshLinks: [],
    })
    expect(withoutInstall.map((option) => option.id)).toEqual(['byo', 'ssh-manual'])
    const withInstall = harnessTargetOptions({
      hasInstall: true,
      containers: [container()],
      deviceSshHosts: [{ alias: 'build', hostname: 'build.example', user: 'jet' }],
      sshLinks: [link()],
    })
    expect(withInstall.map((option) => option.id)).toEqual([
      'local-host',
      'container:dev',
      'byo',
      'ssh-device:build',
      'ssh-link:link-1',
      'ssh-manual',
    ])
    expect(withInstall.find((option) => option.kind === 'local-host')).toMatchObject({
      label: 'Hub machine',
      description: 'The machine running the hub',
    })
    expect(withInstall.find((option) => option.kind === 'ssh-manual')).toMatchObject({
      description: 'SSH connection to a host you enter',
    })
  })

  it('keeps device SSH hosts and hub links even when aliases collide', () => {
    const options = harnessTargetOptions({
      hasInstall: true,
      containers: [],
      deviceSshHosts: [
        { alias: 'build', hostname: 'build.example', user: 'jet', port: 2222 },
        { alias: 'other', hostname: 'other.example' },
      ],
      sshLinks: [link({ name: 'build', alias: 'build' })],
    })
    expect(options.find((option) => option.kind === 'ssh-device')).toMatchObject({
      alias: 'build',
      hostname: 'build.example',
      user: 'jet',
      port: 2222,
      description: 'SSH host · SSH jet@build.example:2222',
    })
    expect(options.find((option) => option.kind === 'ssh-link')).toMatchObject({
      alias: 'build',
      description: 'Hub link · SSH build',
    })
  })

  it('keeps SSH identity from a hub host link', () => {
    const options = harnessTargetOptions({
      hasInstall: false,
      containers: [],
      deviceSshHosts: [],
      sshLinks: [link({ hostname: 'box.example', alias: undefined, user: 'jet', port: 2222 })],
    })
    expect(options.find((option) => option.kind === 'ssh-link')).toMatchObject({
      hostname: 'box.example',
      user: 'jet',
      port: 2222,
    })
  })
})

describe('connection modes', () => {
  it('includes relay only when usable and adds direct and forward when available', () => {
    expect(
      availableConnectionModes({
        target: target('local-host'),
        directAvailable: false,
        relayUsable: true,
      })
    ).toEqual(['relay'])
    expect(
      availableConnectionModes({
        target: target('local-host'),
        directAvailable: false,
        relayUsable: false,
      })
    ).toEqual([])
    expect(
      availableConnectionModes({
        target: target('container'),
        directAvailable: true,
        relayUsable: true,
      })
    ).toEqual(['relay', 'direct'])
    expect(
      availableConnectionModes({
        target: target('container'),
        directAvailable: true,
        relayUsable: false,
      })
    ).toEqual(['direct'])
    expect(
      availableConnectionModes({
        target: target('byo'),
        directAvailable: true,
        relayUsable: true,
      })
    ).toEqual(['relay', 'direct'])
    expect(
      availableConnectionModes({
        target: target('byo'),
        directAvailable: false,
        relayUsable: false,
      })
    ).toEqual([])
    expect(
      availableConnectionModes({
        target: target('ssh-manual'),
        directAvailable: false,
        relayUsable: true,
      })
    ).toEqual(['relay', 'forward'])
    expect(
      availableConnectionModes({
        target: target('ssh-manual'),
        directAvailable: false,
        relayUsable: false,
      })
    ).toEqual(['forward'])
    expect(
      availableConnectionModes({
        target: target('ssh-device'),
        directAvailable: false,
        relayUsable: true,
      })
    ).toEqual(['relay', 'forward'])
    expect(
      availableConnectionModes({
        target: target('ssh-device'),
        directAvailable: true,
        relayUsable: true,
      })
    ).toEqual(['relay', 'direct', 'forward'])
    expect(
      availableConnectionModes({
        target: target('ssh-link'),
        directAvailable: true,
        relayUsable: false,
      })
    ).toEqual(['direct', 'forward'])
  })

  it('prefers relay for SSH targets and direct for local ones when usable', () => {
    for (const kind of ['local-host', 'container'] as const) {
      expect(
        defaultHarnessConnectionMode({
          target: target(kind),
          directAvailable: true,
          relayUsable: true,
        })
      ).toBe('direct')
    }
    for (const kind of ['ssh-device', 'ssh-link', 'ssh-manual'] as const) {
      expect(
        defaultHarnessConnectionMode({
          target: target(kind),
          directAvailable: true,
          relayUsable: true,
        })
      ).toBe('relay')
      expect(
        defaultHarnessConnectionMode({
          target: target(kind),
          directAvailable: true,
          relayUsable: false,
        })
      ).toBe('forward')
    }
    expect(
      defaultHarnessConnectionMode({
        target: target('byo'),
        directAvailable: true,
        relayUsable: true,
      })
    ).toBe('relay')
    expect(
      defaultHarnessConnectionMode({
        target: target('container'),
        directAvailable: false,
        relayUsable: true,
      })
    ).toBe('relay')
    expect(
      defaultHarnessConnectionMode({
        target: target('container'),
        directAvailable: true,
        panelLocal: false,
        relayUsable: true,
      })
    ).toBe('relay')
    expect(
      defaultHarnessConnectionMode({
        target: target('container'),
        directAvailable: true,
        panelLocal: false,
        relayUsable: false,
      })
    ).toBe('direct')
    expect(
      defaultHarnessConnectionMode({
        target: target('local-host'),
        directAvailable: false,
        relayUsable: true,
      })
    ).toBe('relay')
  })

  it('maps modes and install methods', () => {
    expect(
      harnessConnectionTransport({ connectionMode: 'forward', target: target('ssh-manual') })
    ).toBe('forward')
    expect(
      harnessConnectionTransport({ connectionMode: 'relay', target: target('ssh-manual') })
    ).toBe('relay')
    expect(
      harnessConnectionTransport({ connectionMode: 'direct', target: target('container') })
    ).toBe('docker')
    expect(
      harnessConnectionTransport({ connectionMode: 'direct', target: target('local-host') })
    ).toBe('local')
    expect(harnessConnectionMethod(target('local-host'))).toBe('local')
    expect(harnessConnectionMethod(target('container'))).toBe('docker')
    expect(harnessConnectionMethod(target('ssh-device'))).toBe('ssh')
    expect(harnessConnectionMethod(target('ssh-manual'))).toBe('ssh')
    expect(harnessConnectionMethod(target('byo'))).toBeUndefined()
    expect(harnessBinaryConfig('claude')).toEqual({
      label: 'Claude Code',
      placeholder: 'claude',
    })
    expect(harnessBinaryConfig('pi')).toEqual({ label: 'Pi', placeholder: 'pi' })
    expect(harnessBinaryConfig('opencode')).toEqual({
      label: 'OpenCode',
      placeholder: 'opencode',
    })
  })

  it('labels forward separately from direct and relay', () => {
    expect(harnessPairingTransportLabel('forward')).toBe('Forward')
    expect(harnessPairingTransportLabel('relay')).toBe('Relay')
    expect(harnessPairingTransportLabel('local')).toBe('Direct')
    expect(harnessPairingTransportLabel('docker')).toBe('Direct')
  })
})

describe('direct addresses', () => {
  const detected = [
    { scope: 'loopback' as const, host: '127.0.0.1', url: 'ws://127.0.0.1:8788/ws' },
    { scope: 'lan' as const, host: '192.168.1.20', url: 'ws://192.168.1.20:8788/ws' },
    { scope: 'docker' as const, host: '172.17.0.1', url: 'ws://172.17.0.1:8788/ws' },
  ]

  it('filters addresses by what the target can reach', () => {
    expect(
      directAddressCandidates({
        targetKind: 'byo',
        detected,
        containers: [],
        port: 8788,
        dockerReachable: true,
      }).map((address) => address.url)
    ).toEqual(['ws://192.168.1.20:8788/ws'])
    expect(
      directAddressCandidates({
        targetKind: 'local-host',
        detected,
        containers: [],
        port: 8788,
        dockerReachable: true,
      }).map((address) => address.url)
    ).toEqual(['ws://192.168.1.20:8788/ws', 'ws://172.17.0.1:8788/ws'])
  })

  it('adds container gateways only when Docker access allows it', () => {
    const withDocker = directAddressCandidates({
      targetKind: 'container',
      detected: [detected[1]!],
      containers: [container({ gateways: ['172.18.0.1'] })],
      container: 'dev',
      port: 8788,
      dockerReachable: true,
    }).map((address) => address.url)
    expect(withDocker).toContain('ws://172.18.0.1:8788/ws')
    expect(withDocker).toContain('ws://host.docker.internal:8788/ws')
    const withoutDocker = directAddressCandidates({
      targetKind: 'container',
      detected: [detected[1]!],
      containers: [container({ gateways: ['172.18.0.1'] })],
      container: 'dev',
      port: 8788,
      dockerReachable: false,
    }).map((address) => address.url)
    expect(withoutDocker).toEqual(['ws://192.168.1.20:8788/ws'])
  })

  it('uses loopback implicitly only for a local host on a local hub', () => {
    expect(
      implicitLoopbackDirect({
        targetKind: 'local-host',
        panelLocal: true,
        hubUrl: 'ws://127.0.0.1:8788/ws',
      })
    ).toBe(true)
    expect(
      implicitLoopbackDirect({
        targetKind: 'local-host',
        panelLocal: false,
        hubUrl: 'ws://127.0.0.1:8788/ws',
      })
    ).toBe(false)
    expect(
      implicitLoopbackDirect({
        targetKind: 'container',
        panelLocal: true,
        hubUrl: 'ws://127.0.0.1:8788/ws',
      })
    ).toBe(false)
  })

  it('builds complete manual URLs and rejects invalid input', () => {
    expect(buildDirectSocketUrl('10.0.0.5', '8788', 'ws://127.0.0.1:8788/ws')).toBe(
      'ws://10.0.0.5:8788/ws'
    )
    expect(buildDirectSocketUrl('fd00::5', 8788, 'ws://127.0.0.1:8788/ws')).toBe(
      'ws://[fd00::5]:8788/ws'
    )
    expect(buildDirectSocketUrl('', '8788', 'ws://127.0.0.1:8788/ws')).toBeUndefined()
    expect(buildDirectSocketUrl('host', '99999', 'ws://127.0.0.1:8788/ws')).toBeUndefined()
    expect(buildDirectSocketUrl('ws://host', '8788', 'ws://127.0.0.1:8788/ws')).toBeUndefined()
  })

  it('recognizes loopback addresses', () => {
    expect(isLoopbackSocketUrl('ws://127.0.0.1:8788/ws')).toBe(true)
    expect(isLoopbackSocketUrl('ws://localhost:8788/ws')).toBe(true)
    expect(isLoopbackSocketUrl('ws://[::1]:8788/ws')).toBe(true)
    expect(isLoopbackSocketUrl('ws://192.168.1.20:8788/ws')).toBe(false)
    expect(isLoopbackSocketUrl('wss://relay.example/room')).toBe(false)
    expect(isLoopbackSocketUrl('not a url')).toBe(false)
  })
})
