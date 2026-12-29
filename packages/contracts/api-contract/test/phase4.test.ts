import { describe, expect, it } from 'vitest'
import {
  claraAdapterInstallHostInputSchema,
  claraAdapterInstallJobInputSchema,
  claraAdapterInstallJobSchema,
  claraHarnessMutationResponseSchema,
  claraHarnessOfflineAlertsRequestSchema,
  claraHarnessTestResultSchema,
  claraHostAdapterActionResponseSchema,
  claraHostAdapterActionSchema,
  claraInstallInfoSchema,
  claraInstallTargetsSchema,
  claraInterfaceMutationRequestSchema,
  claraInterfacesResponseSchema,
  claraOrchestrationResponseSchema,
  claraOrchestrationUpdateSchema,
  claraRunnerActionRequestSchema,
  claraRunnerReportSchema,
  claraServiceLogsResponseSchema,
  claraServicesResponseSchema,
  claraSshLinkInputSchema,
  claraSshLinkListSchema,
  claraSshLinkLogsResponseSchema,
  claraSshLinkUpdateSchema,
} from '../src/index.ts'

const now = '2026-12-20T00:00:00.000Z'

const service = {
  name: 'engine',
  desired: true,
  observed: 'running',
  state: 'running',
  reachable: true,
  url: 'http://127.0.0.1:8789',
  port: 8789,
  pid: 123,
  restarts: 0,
  managed: true,
  protocol: 2,
  expectedProtocol: 2,
  drift: false,
}

const sshLink = {
  id: 'link-1',
  name: 'Build host',
  alias: 'build-box',
  remotePort: 8788,
  desired: 'down',
  state: 'stopped',
  reachable: false,
  adapters: [],
  createdAt: now,
  updatedAt: now,
}

describe('Phase 4 install, SSH link, harness, and host contracts', () => {
  it('validates install info, targets, and jobs', () => {
    expect(
      claraInstallInfoSchema.parse({
        enabled: true,
        available: true,
        registry: { provider: 'clara', checkedAt: now, sources: [], entries: [] },
      })
    ).toMatchObject({ available: true })
    expect(
      claraInstallTargetsSchema.parse({
        ssh: { available: true, hosts: [{ alias: 'build-box', hostname: 'build.example' }] },
        docker: { available: false, containers: [] },
      })
    ).toMatchObject({ ssh: { available: true } })
    const input = {
      kind: 'opencode',
      method: 'ssh',
      pairingCode: 'clara-harness1_code',
      host: { alias: 'build-box' },
    }
    expect(claraAdapterInstallJobInputSchema.parse(input)).toEqual(input)
    expect(claraAdapterInstallJobInputSchema.safeParse({ ...input, extra: true }).success).toBe(
      false
    )
    expect(claraAdapterInstallHostInputSchema.safeParse({ port: 0 }).success).toBe(true)
    expect(
      claraAdapterInstallJobSchema.parse({
        id: 'job-1',
        kind: 'opencode',
        method: 'local',
        target: 'this machine',
        state: 'running',
        startedAt: now,
        lines: [],
      })
    ).toMatchObject({ state: 'running' })
  })

  it('validates SSH link requests, responses, and log queries', () => {
    expect(claraSshLinkInputSchema.parse({ alias: 'build-box', remotePort: 8788 })).toEqual({
      alias: 'build-box',
      remotePort: 8788,
    })
    expect(claraSshLinkInputSchema.safeParse({ remotePort: 8788, command: 'x' }).success).toBe(
      false
    )
    expect(claraSshLinkUpdateSchema.parse({ name: 'Renamed' })).toEqual({ name: 'Renamed' })
    expect(claraSshLinkListSchema.parse({ links: [sshLink] })).toEqual({ links: [sshLink] })
    expect(
      claraSshLinkLogsResponseSchema.parse({
        linkId: 'link-1',
        entries: [{ at: now, source: 'link', line: 'hello' }],
        truncated: false,
      })
    ).toMatchObject({ linkId: 'link-1' })
  })

  it('validates harness controls and orchestration updates', () => {
    expect(claraHarnessOfflineAlertsRequestSchema.parse({ enabled: false })).toEqual({
      enabled: false,
    })
    expect(
      claraHarnessOfflineAlertsRequestSchema.safeParse({ enabled: true, extra: 1 }).success
    ).toBe(false)
    expect(
      claraHarnessTestResultSchema.parse({ ok: true, code: 'ok', latencyMs: 3, checkedAt: now })
    ).toMatchObject({ ok: true })
    const emptyHarness = {
      configured: true,
      paired: 0,
      online: 0,
      desired: true,
      effective: true,
    }
    expect(
      claraHarnessMutationResponseSchema.parse({ harnesses: [], harness: emptyHarness })
    ).toMatchObject({ harnesses: [] })
    expect(claraOrchestrationUpdateSchema.parse({ enabled: true })).toEqual({ enabled: true })
    expect(claraOrchestrationUpdateSchema.safeParse({ enabled: true, extra: 1 }).success).toBe(
      false
    )
    expect(
      claraOrchestrationResponseSchema.parse({
        orchestration: {
          desired: false,
          effective: false,
          state: 'stopped',
          url: 'http://127.0.0.1:8789',
        },
      })
    ).toMatchObject({ orchestration: { state: 'stopped' } })
  })

  it('validates services, interfaces, and runner host reports', () => {
    expect(
      claraServicesResponseSchema.parse({
        schemaVersion: 1,
        generatedAt: now,
        version: '0.1.0',
        role: 'hub',
        hub: { ...service, name: 'hub' },
        services: [{ ...service, name: 'hub' }, service],
      })
    ).toMatchObject({ role: 'hub' })
    expect(
      claraServiceLogsResponseSchema.parse({
        name: 'engine',
        path: '/tmp/engine.log',
        lines: ['one'],
        truncated: false,
      })
    ).toMatchObject({ name: 'engine' })
    expect(
      claraInterfacesResponseSchema.parse({
        interfaces: [
          { kind: 'desktop', installed: true, version: '1.0.0', path: '/bin/desktop' },
          { kind: 'tui', installed: false },
        ],
      })
    ).toMatchObject({
      interfaces: [
        { kind: 'desktop', installed: true },
        { kind: 'tui', installed: false },
      ],
    })
    expect(claraInterfaceMutationRequestSchema.parse({ registryId: 'official' })).toEqual({
      registryId: 'official',
    })
    expect(claraInterfaceMutationRequestSchema.safeParse({ bad: true }).success).toBe(false)
    expect(claraRunnerActionRequestSchema.parse({ workspace: '/tmp/work' })).toEqual({
      workspace: '/tmp/work',
    })
    expect(
      claraRunnerReportSchema.parse({
        engine: { url: 'http://127.0.0.1:8789', reachable: true, error: null },
        hub: { enabled: true, base: '/home/work', wanted: [] },
        managers: { supervisorPid: 10, managerPid: null },
        device: {
          managed: null,
          lock: null,
          consumers: [],
          desired: [],
          disabled: [],
          log: '/tmp/runner.log',
        },
        // An adapter-managed runner registers without a version.
        runners: [
          {
            id: 'row',
            runnerId: 'runner',
            harness: 'clara-runner',
            machine: 'build-box',
            workspace: '/home/work',
            platform: 'linux-x64',
            version: null,
            labels: [],
            capabilities: ['script'],
            ageMs: 1,
            uptimeMs: null,
            live: true,
          },
        ],
      })
    ).toMatchObject({ hub: { enabled: true } })
  })

  it('validates host adapter actions and responses', () => {
    expect(claraHostAdapterActionSchema.parse('start')).toBe('start')
    expect(claraHostAdapterActionSchema.parse('stop')).toBe('stop')
    expect(claraHostAdapterActionSchema.safeParse('restart').success).toBe(false)
    expect(claraHostAdapterActionResponseSchema.parse({ ok: true })).toEqual({ ok: true })
    expect(claraHostAdapterActionResponseSchema.safeParse({ ok: false }).success).toBe(false)
  })
})
