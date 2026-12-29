import { describe, expect, it } from 'vitest'
import { createClaraClient } from '../src/index.ts'

type Recorded = {
  method: string
  url: string
  headers: Headers
  body?: string
  signal?: AbortSignal
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fakeFetch(handler: (request: Request) => Response | Promise<Response>): {
  fetch: typeof globalThis.fetch
  requests: Recorded[]
} {
  const requests: Recorded[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    requests.push({
      method: request.method,
      url: request.url,
      headers: request.headers,
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
      ...(init?.signal ? { signal: init.signal } : {}),
    })
    return handler(request)
  }
  return { fetch: fetch as typeof globalThis.fetch, requests }
}

const now = '2026-12-20T00:00:00.000Z'

describe('Clara API client Phase 4 host and harness calls', () => {
  it('calls adapter install info, targets, and jobs', async () => {
    const job = {
      id: 'job-1',
      kind: 'opencode',
      method: 'local',
      target: 'this machine',
      state: 'running',
      startedAt: now,
      lines: [],
    }
    const fake = fakeFetch((request) => {
      if (request.url.includes('/targets')) {
        return json({
          ssh: { available: true, hosts: [] },
          docker: { available: false, containers: [] },
        })
      }
      if (request.url.includes('/jobs/job%2F1')) {
        return json({ ok: true })
      }
      if (request.url.endsWith('/jobs')) return json(job)
      return json({
        enabled: true,
        available: true,
        registry: { provider: 'clara', checkedAt: now, sources: [], entries: [] },
      })
    })
    const client = createClaraClient({ fetch: fake.fetch })

    await client.install.info({ refresh: true })
    await client.install.targets()
    await client.install.startJob({
      kind: 'opencode',
      method: 'local',
      pairingCode: 'code',
    })
    await client.install.job({ id: 'job-1' })
    await client.install.cancelJob({ id: 'job/1' })

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://clara.api/v1/install?refresh=true',
      'GET http://clara.api/v1/install/targets',
      'POST http://clara.api/v1/install/jobs',
      'GET http://clara.api/v1/install/jobs/job-1',
      'DELETE http://clara.api/v1/install/jobs/job%2F1',
    ])
    expect(JSON.parse(fake.requests[2]?.body ?? '{}')).toMatchObject({
      kind: 'opencode',
      method: 'local',
      pairingCode: 'code',
    })
  })

  it('calls harness controls and SSH link operations', async () => {
    const link = {
      id: 'link-1',
      name: 'Build host',
      remotePort: 8788,
      desired: 'down',
      state: 'stopped',
      reachable: false,
      adapters: [],
      createdAt: now,
      updatedAt: now,
    }
    const fake = fakeFetch((request) => {
      if (request.url.includes('/ssh-links')) {
        if (request.method === 'DELETE') return json({ ok: true })
        if (request.url.includes('/logs')) {
          return json({ linkId: 'link-1', entries: [], truncated: false })
        }
        if (request.url.endsWith('/ssh-links')) return json({ links: [link] })
        return json({ link })
      }
      if (request.url.includes('/offline-alerts')) {
        return json({
          harnesses: [],
          harness: { configured: true, paired: 0, online: 0, desired: true, effective: true },
        })
      }
      if (request.url.includes('/test')) {
        return json({ ok: true, code: 'ok', latencyMs: 1, checkedAt: now })
      }
      if (request.url.includes('/update')) return json({ from: '0.1.0', to: '0.2.0' })
      return json({
        harnesses: [],
        harness: { configured: true, paired: 0, online: 0, desired: true, effective: true },
      })
    })
    const client = createClaraClient({ fetch: fake.fetch })

    await client.harness.test({ id: 'h/1' })
    await client.harness.update({ id: 'h1' })
    await client.harness.setOfflineAlerts({ id: 'h1', enabled: false })
    await client.harness.runnerDetails({ id: 'h/1' })
    await client.harness.stopRunnerWorkspace({ id: 'h1', workspace: '/work/app' })
    await client.harness.runnerLogs({ id: 'h1', tail: 20 })
    await client.harness.forget({ id: 'h1' })
    await client.harness.remove({ id: 'h1' })
    await client.sshLinks.list()
    await client.sshLinks.create({ alias: 'build-box', remotePort: 8788 })
    await client.sshLinks.update({ id: 'link-1', name: 'Renamed' })
    await client.sshLinks.open({ id: 'link-1' })
    await client.sshLinks.close({ id: 'link-1' })
    await client.sshLinks.refresh({ id: 'link-1' })
    await client.sshLinks.startAdapter({ id: 'link-1', harnessId: 'h/1' })
    await client.sshLinks.stopAdapter({ id: 'link-1', harnessId: 'h1' })
    await client.sshLinks.logs({
      id: 'link-1',
      source: 'adapter',
      harnessId: 'h 1',
      limit: 20,
    })
    await client.sshLinks.remove({ id: 'link-2' })

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'POST http://clara.api/v1/harnesses/h%2F1/test',
      'POST http://clara.api/v1/harnesses/h1/update',
      'POST http://clara.api/v1/harnesses/h1/offline-alerts',
      'GET http://clara.api/v1/harnesses/h%2F1/runner/details',
      'POST http://clara.api/v1/harnesses/h1/runner/workspaces/stop',
      'GET http://clara.api/v1/harnesses/h1/runner/logs?tail=20',
      'POST http://clara.api/v1/harnesses/h1/forget',
      'DELETE http://clara.api/v1/harnesses/h1',
      'GET http://clara.api/v1/ssh-links',
      'POST http://clara.api/v1/ssh-links',
      'PATCH http://clara.api/v1/ssh-links/link-1',
      'POST http://clara.api/v1/ssh-links/link-1/open',
      'POST http://clara.api/v1/ssh-links/link-1/close',
      'POST http://clara.api/v1/ssh-links/link-1/refresh',
      'POST http://clara.api/v1/ssh-links/link-1/adapters/h%2F1/start',
      'POST http://clara.api/v1/ssh-links/link-1/adapters/h1/stop',
      'GET http://clara.api/v1/ssh-links/link-1/logs?source=adapter&harnessId=h+1&limit=20',
      'DELETE http://clara.api/v1/ssh-links/link-2',
    ])
    expect(JSON.parse(fake.requests[2]?.body ?? '{}')).toEqual({ enabled: false })
    expect(JSON.parse(fake.requests[4]?.body ?? '{}')).toEqual({ workspace: '/work/app' })
    expect(JSON.parse(fake.requests[9]?.body ?? '{}')).toEqual({
      alias: 'build-box',
      remotePort: 8788,
    })
    expect(JSON.parse(fake.requests[10]?.body ?? '{}')).toEqual({ name: 'Renamed' })
  })

  it('calls orchestration, services, adapters, interfaces, and runners', async () => {
    const fake = fakeFetch((request) => {
      if (request.url.includes('/orchestration')) {
        return json({
          orchestration: {
            desired: true,
            effective: true,
            state: 'local',
            url: 'http://127.0.0.1:8789',
          },
        })
      }
      if (request.url.includes('/adapters/')) {
        return json({ ok: true })
      }
      if (request.url.includes('/services/engine/logs')) {
        return json({ name: 'engine', path: '/tmp/engine.log', lines: [], truncated: false })
      }
      if (request.url.includes('/services')) {
        const service = {
          name: 'engine',
          desired: true,
          observed: 'running',
          state: 'running',
          reachable: true,
          url: 'http://127.0.0.1:8789',
          port: 8789,
          pid: 1,
          restarts: 0,
          managed: true,
        }
        return json({
          schemaVersion: 1,
          generatedAt: now,
          version: '0.1.0',
          role: 'hub',
          hub: { ...service, name: 'hub' },
          services: [{ ...service, name: 'hub' }, service],
        })
      }
      if (request.url.includes('/interfaces')) {
        if (request.url.includes('/tui/install')) {
          return json({
            kind: 'tui',
            action: 'install',
            interfaces: [{ kind: 'tui', installed: true, version: '1.0.0' }],
          })
        }
        return json({
          interfaces: [
            { kind: 'desktop', installed: false },
            { kind: 'tui', installed: false },
          ],
        })
      }
      if (request.url.includes('/runners/logs')) {
        return json({ path: '/tmp/runner.log', lines: [], truncated: false })
      }
      return json({
        engine: { url: 'http://127.0.0.1:8789', reachable: true, error: null },
        hub: { enabled: true, base: '/home/work', wanted: [] },
        managers: { supervisorPid: 1, managerPid: null },
        device: {
          managed: null,
          lock: null,
          consumers: [],
          desired: [],
          disabled: [],
          log: '/tmp/runner.log',
        },
        runners: [],
      })
    })
    const client = createClaraClient({ fetch: fake.fetch })

    await client.orchestration.get()
    await client.orchestration.update({ enabled: true })
    await client.services.list()
    await client.services.action({ name: 'engine', action: 'restart' })
    await client.services.logs({ name: 'engine', tail: 40 })
    await client.interfaces.list()
    await client.interfaces.mutate({ kind: 'tui', action: 'install', registryId: 'official' })
    await client.adapters.action({ kind: 'opencode', action: 'stop' })
    await client.runners.status({ workspace: '/tmp/work' })
    await client.runners.action({ action: 'stop', workspace: '/tmp/work' })
    await client.runners.logs({ tail: 10 })

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://clara.api/v1/orchestration',
      'PUT http://clara.api/v1/orchestration',
      'GET http://clara.api/v1/services',
      'POST http://clara.api/v1/services/engine/restart',
      'GET http://clara.api/v1/services/engine/logs?tail=40',
      'GET http://clara.api/v1/interfaces',
      'POST http://clara.api/v1/interfaces/tui/install',
      'POST http://clara.api/v1/adapters/opencode/stop',
      'GET http://clara.api/v1/runners?workspace=%2Ftmp%2Fwork',
      'POST http://clara.api/v1/runners/stop',
      'GET http://clara.api/v1/runners/logs?tail=10',
    ])
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({ enabled: true })
    expect(JSON.parse(fake.requests[6]?.body ?? '{}')).toEqual({ registryId: 'official' })
    expect(JSON.parse(fake.requests[9]?.body ?? '{}')).toEqual({ workspace: '/tmp/work' })
  })
})
