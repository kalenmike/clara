import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Runtime, Store, defaultConfigPath } from '@clara/orchestration'
import { createEngineServer, readEngineAssetBundle, type EngineServer } from '../src/server.ts'

const workspace = fileURLToPath(new URL('../../../', import.meta.url))
const config = defaultConfigPath()
if (!config) throw new Error('bundled default config is missing')
const token = 'test-token'
let app: EngineServer
let base: string
let runtime: Runtime

beforeAll(async () => {
  const store = new Store(':memory:')
  runtime = new Runtime({ store, configPath: config })
  app = createEngineServer({
    runtime,
    token,
    port: 0,
    tickMs: 60_000,
    workspace,
    configPath: config,
  })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', () => resolve()))
  const address = app.server.address() as AddressInfo
  base = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  await app.close()
})

function auth(headers: Record<string, string> = {}): Record<string, string> {
  return { authorization: `Bearer ${token}`, ...headers }
}

describe('engine HTTP service', () => {
  it('rejects unauthenticated requests but leaves health open', async () => {
    const health = await fetch(`${base}/health`)
    expect(health.status).toBe(200)
    const denied = await fetch(`${base}/v1/runs`)
    expect(denied.status).toBe(401)
  })

  it('advertises whether it runs locally or in a container', async () => {
    const previous = process.env.CLARA_ENGINE_CONTAINER
    try {
      delete process.env.CLARA_ENGINE_CONTAINER
      const local = (await (await fetch(`${base}/health`)).json()) as Record<string, unknown>
      expect(local).toMatchObject({ ok: true, service: 'clara-engine', mode: 'local' })

      process.env.CLARA_ENGINE_CONTAINER = '1'
      const container = (await (await fetch(`${base}/health`)).json()) as Record<string, unknown>
      expect(container).toMatchObject({ mode: 'container' })
    } finally {
      if (previous === undefined) delete process.env.CLARA_ENGINE_CONTAINER
      else process.env.CLARA_ENGINE_CONTAINER = previous
    }
  })

  it('reports its configured workspace to authenticated callers', async () => {
    const denied = await fetch(`${base}/v1/config`)
    expect(denied.status).toBe(401)

    const response = await fetch(`${base}/v1/config`, { headers: auth() })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      workspace,
      configSource: 'file',
      configPath: config,
    })
  })

  it('stores, reports, and clears routing scopes', async () => {
    const routingWorkspace = join(tmpdir(), 'clara-engine-routing-api')
    const write = (payload: Record<string, unknown>) =>
      fetch(`${base}/v1/routing`, {
        method: 'PUT',
        headers: auth({ 'content-type': 'application/json' }),
        body: JSON.stringify({ workspace: routingWorkspace, ...payload }),
      })

    const denied = await fetch(`${base}/v1/routing`)
    expect(denied.status).toBe(401)

    const created = await write({
      scope_type: 'workspace',
      adapter: 'opencode',
      provider: 'api-provider',
      model: 'api-model',
    })
    expect(created.status).toBe(200)
    expect(await created.json()).toMatchObject({
      workspace: routingWorkspace,
      scopes: [
        {
          scope_type: 'workspace',
          scope_id: routingWorkspace,
          adapter: 'opencode',
          provider: 'api-provider',
          model: 'api-model',
        },
      ],
    })

    const step = await write({
      scope_type: 'step',
      scope_id: 'pipeline/1-step',
      model: 'step-model',
    })
    expect(step.status).toBe(200)
    expect(((await step.json()) as { scopes: unknown[] }).scopes).toHaveLength(2)

    const invalid = await write({ scope_type: 'galaxy', scope_id: 'x' })
    expect(invalid.status).toBe(422)

    const cleared = await write({ scope_type: 'workspace' })
    expect(cleared.status).toBe(200)
    expect(((await cleared.json()) as { scopes: unknown[] }).scopes).toMatchObject([
      { scope_type: 'step', scope_id: 'pipeline/1-step', model: 'step-model' },
    ])

    const listed = await fetch(
      `${base}/v1/routing?workspace=${encodeURIComponent(routingWorkspace)}`,
      { headers: auth() }
    )
    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({
      workspace: routingWorkspace,
      scopes: [{ scope_type: 'step', model: 'step-model' }],
    })
  })

  it('reports a workspace config when no explicit config is set', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-engine-workspace-config-'))
    const local = createEngineServer({
      runtime: new Runtime({ store: new Store(':memory:') }),
      token,
      port: 0,
      tickMs: 60_000,
      workspace: dir,
    })
    try {
      mkdirSync(join(dir, 'orchestration'))
      const workspaceConfig = join(dir, 'orchestration', 'index.yml')
      writeFileSync(
        workspaceConfig,
        'id: temp\nname: Temp\nversion: 1\npipelines:\n  main:\n    steps:\n      - name: one\n'
      )
      await new Promise<void>((resolve) => local.server.listen(0, '127.0.0.1', () => resolve()))
      const address = local.server.address() as AddressInfo
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/config`, {
        headers: auth(),
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        workspace: dir,
        configSource: 'workspace',
        configPath: workspaceConfig,
      })
    } finally {
      await local.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('returns the resolved package catalog', async () => {
    const response = await fetch(`${base}/v1/catalog?workspace=${encodeURIComponent(workspace)}`, {
      headers: auth(),
    })
    expect(response.status).toBe(200)
    const packages = (await response.json()) as Array<{
      id: string
      entry: Record<string, unknown>
    }>
    expect(Array.isArray(packages)).toBe(true)
    expect(packages.map((pkg) => pkg.id)).toEqual(
      expect.arrayContaining(['orchestration', 'software'])
    )
    expect(packages.find((pkg) => pkg.id === 'software')?.entry).toEqual({
      router: 'classifier',
    })
  })

  it('returns the configured catalog when no workspace is given', async () => {
    const response = await fetch(`${base}/v1/catalog`, { headers: auth() })
    expect(response.status).toBe(200)
    const packages = (await response.json()) as Array<{ id: string }>
    expect(packages.map((pkg) => pkg.id)).toEqual(
      expect.arrayContaining(['orchestration', 'software'])
    )
  })

  it('starts and advances a run through the REST API', async () => {
    const started = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ workspace, prompt: 'patch it', target: 'std:maintenance/rebuild' }),
    })
    expect(started.status).toBe(201)
    const body = (await started.json()) as {
      run: { id: number }
      work: Array<{ step_path: string; work_token: string; name: string }>
    }
    expect(body.work[0].name).toBe('capture_setup')
    const completed = await fetch(
      `${base}/v1/runs/${body.run.id}/steps/${encodeURIComponent(body.work[0].step_path)}/complete`,
      {
        method: 'POST',
        headers: auth({ 'content-type': 'application/json' }),
        body: JSON.stringify({ work_token: body.work[0].work_token, result: 'done' }),
      }
    )
    expect(completed.status).toBe(200)
    const advanced = (await completed.json()) as { ready: Array<{ name: string }> }
    expect(advanced.ready[0].name).toBe('build')
  })

  it('starts a run in the configured workspace when none is sent', async () => {
    const started = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ prompt: 'patch it', target: 'std:maintenance/rebuild' }),
    })
    expect(started.status).toBe(201)
    const body = (await started.json()) as {
      run: { workspace: string }
      work: Array<{ name: string }>
    }
    expect(body.run.workspace).toBe(resolve(workspace))
    expect(body.work[0].name).toBe('capture_setup')
  })

  it('requires the work token to renew a step lease', async () => {
    const started = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ workspace, prompt: 'patch it', target: 'std:maintenance/rebuild' }),
    })
    const body = (await started.json()) as {
      run: { id: number }
      work: Array<{ step_path: string; work_token: string }>
    }
    const path = encodeURIComponent(body.work[0].step_path)
    const url = `${base}/v1/runs/${body.run.id}/steps/${path}/heartbeat`

    const denied = await fetch(url, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({}),
    })
    expect(denied.status).toBe(422)
    expect(((await denied.json()) as { error: { code: string } }).error.code).toBe('lease_invalid')

    const renewed = await fetch(url, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ work_token: body.work[0].work_token }),
    })
    expect(renewed.status).toBe(200)
    expect(((await renewed.json()) as { status: string }).status).toBe('running')
  })

  it('attaches to a running step to recover its work order', async () => {
    const started = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ workspace, prompt: 'patch it', target: 'std:maintenance/rebuild' }),
    })
    const body = (await started.json()) as {
      run: { id: number }
      work: Array<{
        step_path: string
        work_token: string
        attempt: number
        kind: string
        workspace: string
      }>
    }
    const work = body.work[0]
    const url = `${base}/v1/runs/${body.run.id}/steps/${encodeURIComponent(work.step_path)}/attach`

    const attached = await fetch(url, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ attempt: work.attempt }),
    })
    expect(attached.status).toBe(200)
    expect(await attached.json()).toMatchObject({
      run_id: body.run.id,
      step_path: work.step_path,
      kind: work.kind,
      workspace: work.workspace,
      work_token: work.work_token,
    })

    const stale = await fetch(url, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ attempt: work.attempt + 1 }),
    })
    expect(stale.status).toBe(422)
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe(
      'step_attempt_mismatch'
    )

    const invalid = await fetch(url, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ attempt: 'one' }),
    })
    expect(invalid.status).toBe(400)
    expect(((await invalid.json()) as { error: { code: string } }).error.code).toBe('bad_attempt')

    const missing = await fetch(
      `${base}/v1/runs/${body.run.id}/steps/${encodeURIComponent('missing')}/attach`,
      {
        method: 'POST',
        headers: auth({ 'content-type': 'application/json' }),
        body: JSON.stringify({}),
      }
    )
    expect(missing.status).toBe(422)
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe('step_missing')

    const completed = await fetch(
      `${base}/v1/runs/${body.run.id}/steps/${encodeURIComponent(work.step_path)}/complete`,
      {
        method: 'POST',
        headers: auth({ 'content-type': 'application/json' }),
        body: JSON.stringify({ work_token: work.work_token, result: 'done' }),
      }
    )
    expect(completed.status).toBe(200)

    const finished = await fetch(url, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({}),
    })
    expect(finished.status).toBe(422)
    expect(((await finished.json()) as { error: { code: string } }).error.code).toBe(
      'step_not_running'
    )
  })

  it('lists run summaries without pinned snapshots', async () => {
    for (const path of ['/v1/runs', '/v1/runs?summary=1']) {
      const response = await fetch(`${base}${path}`, { headers: auth() })
      expect(response.status).toBe(200)
      const runs = (await response.json()) as Array<Record<string, unknown>>
      expect(runs.length).toBeGreaterThan(0)
      expect(runs.every((run) => 'id' in run && !('snapshot' in run))).toBe(true)
    }
  })

  it('keeps prompts, lease tokens, and pinned trees out of status summaries', async () => {
    const list = (await (await fetch(`${base}/v1/runs`, { headers: auth() })).json()) as Array<{
      id: number
    }>
    const runID = list[0].id
    const status = (await (
      await fetch(`${base}/v1/runs/${runID}`, { headers: auth() })
    ).json()) as {
      run: Record<string, unknown>
      steps: Array<Record<string, unknown>>
      children: Array<Record<string, unknown>>
    }
    expect('snapshot' in status.run).toBe(false)
    expect(status.children.every((run) => !('snapshot' in run))).toBe(true)
    expect(status.steps.length).toBeGreaterThan(0)
    expect(
      status.steps.every(
        (step) =>
          !('prompt' in step) && !('policy' in step) && !('limits' in step) && !('lease_id' in step)
      )
    ).toBe(true)

    const denied = await fetch(`${base}/v1/runs/${runID}/snapshot`)
    expect(denied.status).toBe(401)

    const pinned = (await (
      await fetch(`${base}/v1/runs/${runID}/snapshot`, { headers: auth() })
    ).json()) as { run_id: number; hash: string; snapshot: string }
    expect(pinned.run_id).toBe(runID)
    expect(pinned.hash).toBe(String(status.run.hash))
    expect(JSON.parse(pinned.snapshot)).toMatchObject({ kind: 'pipeline' })

    const scriptStep = status.steps.find((step) => step.type === 'script') ?? status.steps[0]
    const stepPath = String(scriptStep.path)
    const detail = (await (
      await fetch(`${base}/v1/runs/${runID}/steps/${encodeURIComponent(stepPath)}`, {
        headers: auth(),
      })
    ).json()) as Record<string, unknown>
    expect(detail.path).toBe(stepPath)
    expect(typeof (detail.script as { command?: string } | undefined)?.command).toBe('string')
    expect('lease_id' in detail).toBe(true)
  })

  it('fails closed for strict runs until an adapter is registered', async () => {
    const denied = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ workspace, prompt: 'build it', target: 'std:software/feature' }),
    })
    expect(denied.status).toBe(422)
    const error = (await denied.json()) as { error: { code: string } }
    expect(error.error.code).toBe('enforcement_unavailable')

    const registered = await fetch(`${base}/v1/adapters/register`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({
        harness: 'opencode',
        workspace,
        capabilities: ['tool_policy', 'turn_limit', 'token_limit'],
      }),
    })
    expect(registered.status).toBe(200)

    const started = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ workspace, prompt: 'build it', target: 'std:software/feature' }),
    })
    expect(started.status).toBe(201)
  })

  it('claims work for a workspace that only exists on the runner machine', async () => {
    const remote = join(tmpdir(), 'clara-engine-absent-runner-workspace')
    rmSync(remote, { recursive: true, force: true })

    const registered = await fetch(`${base}/v1/adapters/register`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({
        id: 'runner-absent-workspace',
        harness: 'clara-runner',
        role: 'runner',
        workspace: remote,
        capabilities: ['script'],
      }),
    })
    expect(registered.status).toBe(200)

    const denied = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({
        workspace: remote,
        prompt: 'patch it',
        target: 'std:maintenance/rebuild',
      }),
    })
    expect(denied.status).toBe(422)
    const error = (await denied.json()) as { error: { code: string } }
    expect(error.error.code).toBe('workspace_missing')

    const started = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({
        workspace,
        prompt: 'patch it',
        target: 'std:maintenance/rebuild',
        capabilities: ['agent'],
        origin: { harness: 'opencode', workspace: remote },
      }),
    })
    expect(started.status).toBe(201)

    const claim = await fetch(`${base}/v1/work/next`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({
        workspace: remote,
        capabilities: ['script'],
        runner: { id: 'runner-absent-workspace', labels: [] },
      }),
    })
    expect(claim.status).toBe(200)
    const orders = (await claim.json()) as Array<{ kind: string; workspace: string }>
    expect(orders.length).toBeGreaterThan(0)
    expect(orders.every((order) => order.kind === 'script')).toBe(true)
    expect(orders[0].workspace).toBe(remote)
  })

  it('returns attempt history per run and per step', async () => {
    const started = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ workspace, prompt: 'patch it', target: 'std:content' }),
    })
    const body = (await started.json()) as {
      run: { id: number }
      work: Array<{ step_path: string; work_token: string }>
    }
    const path = body.work[0].step_path
    const failed = await fetch(
      `${base}/v1/runs/${body.run.id}/steps/${encodeURIComponent(path)}/fail`,
      {
        method: 'POST',
        headers: auth({ 'content-type': 'application/json' }),
        body: JSON.stringify({ work_token: body.work[0].work_token, error: 'boom' }),
      }
    )
    expect(failed.status).toBe(200)

    const denied = await fetch(`${base}/v1/runs/${body.run.id}/attempts`)
    expect(denied.status).toBe(401)

    const all = (await (
      await fetch(`${base}/v1/runs/${body.run.id}/attempts`, { headers: auth() })
    ).json()) as Array<Record<string, unknown>>
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({
      run_id: body.run.id,
      step_path: path,
      attempt: 1,
      status: 'retry',
      error: 'boom',
    })

    const perStep = (await (
      await fetch(`${base}/v1/runs/${body.run.id}/steps/${encodeURIComponent(path)}/attempts`, {
        headers: auth(),
      })
    ).json()) as Array<Record<string, unknown>>
    expect(perStep).toHaveLength(1)

    const missing = await fetch(
      `${base}/v1/runs/${body.run.id}/steps/${encodeURIComponent('missing')}/attempts`,
      { headers: auth() }
    )
    expect(missing.status).toBe(422)
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe('step_missing')
  })

  it('claims a terminal delivery once and releases it for a retry', async () => {
    const started = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ workspace, prompt: 'patch it', target: 'std:maintenance/rebuild' }),
    })
    const body = (await started.json()) as { run: { id: number } }
    const claimURL = `${base}/v1/runs/${body.run.id}/delivery/claim`
    const releaseURL = `${base}/v1/runs/${body.run.id}/delivery/release`
    const claim = (terminal: boolean) =>
      fetch(claimURL, {
        method: 'POST',
        headers: auth({ 'content-type': 'application/json' }),
        body: JSON.stringify({ terminal }),
      })

    const before = await claim(true)
    expect(await before.json()).toEqual({ terminal: false, alerts: [] })

    runtime.store.updateRun(body.run.id, {
      state: 'completed',
      finished_at: new Date().toISOString(),
    })

    const responses = await Promise.all([claim(true), claim(true)])
    const results = (await Promise.all(responses.map((response) => response.json()))) as Array<{
      terminal: boolean
      alerts: number[]
    }>
    expect(results.filter((result) => result.terminal)).toHaveLength(1)
    expect(results.filter((result) => !result.terminal)).toHaveLength(1)

    const released = await fetch(releaseURL, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ terminal: true }),
    })
    expect(await released.json()).toEqual({ ok: true })

    const retried = await claim(true)
    expect(await retried.json()).toEqual({ terminal: true, alerts: [] })
  })

  it('claims each delivery alert once and releases named alerts', async () => {
    const generated = await fetch(`${base}/v1/runs`, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ workspace, prompt: 'patch it', target: 'std:maintenance/rebuild' }),
    })
    const body = (await generated.json()) as { run: { id: number } }
    const alert = runtime.store.alert({
      run_id: body.run.id,
      step_path: null,
      kind: 'failure',
      title: 'Test alert',
      body: 'boom',
    })
    const claimURL = `${base}/v1/runs/${body.run.id}/delivery/claim`
    const releaseURL = `${base}/v1/runs/${body.run.id}/delivery/release`
    const claim = () =>
      fetch(claimURL, {
        method: 'POST',
        headers: auth({ 'content-type': 'application/json' }),
        body: JSON.stringify({ alert_ids: [alert.id] }),
      })

    expect(await (await claim()).json()).toEqual({ terminal: false, alerts: [alert.id] })
    expect(await (await claim()).json()).toEqual({ terminal: false, alerts: [] })

    await fetch(releaseURL, {
      method: 'POST',
      headers: auth({ 'content-type': 'application/json' }),
      body: JSON.stringify({ alert_ids: [alert.id] }),
    })
    expect(await (await claim()).json()).toEqual({ terminal: false, alerts: [alert.id] })
  })

  it('serves the MCP tool surface over Streamable HTTP', async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: auth() },
    })
    const client = new Client({ name: 'test', version: '1.0.0' })
    await client.connect(transport)
    const tools = await client.listTools()
    expect(tools.tools.map((tool) => tool.name)).toContain('clara_start')
    expect(tools.tools.map((tool) => tool.name)).toContain('clara_spawn')
    expect(tools.tools.map((tool) => tool.name)).toContain('clara_attempts')
    const startTool = tools.tools.find((tool) => tool.name === 'clara_start')
    expect(startTool?.inputSchema.properties).not.toHaveProperty('workspace')
    expect(startTool?.inputSchema.properties).not.toHaveProperty('target')
    const catalogTool = tools.tools.find((tool) => tool.name === 'clara_catalog')
    expect(catalogTool?.inputSchema.properties ?? {}).toEqual({})
    const result = await client.callTool({
      name: 'clara_start',
      arguments: { prompt: 'patch it' },
    })
    expect(result.isError).toBeFalsy()
    const started = result.structuredContent as {
      run: { id: number; workspace: string } & Record<string, unknown>
    }
    expect(started.run.workspace).toBe(resolve(workspace))
    expect('snapshot' in started.run).toBe(false)

    const listed = await client.callTool({ name: 'clara_list', arguments: {} })
    const items = (listed.structuredContent as { items: Array<Record<string, unknown>> }).items
    expect(items.every((run) => !('snapshot' in run))).toBe(true)

    const status = await client.callTool({
      name: 'clara_status',
      arguments: { run_id: started.run.id },
    })
    const detail = status.structuredContent as {
      run: Record<string, unknown>
      steps: Array<Record<string, unknown>>
    }
    expect('snapshot' in detail.run).toBe(false)
    expect(detail.steps.every((step) => !('prompt' in step) && !('lease_id' in step))).toBe(true)

    const attempts = await client.callTool({
      name: 'clara_attempts',
      arguments: { run_id: started.run.id },
    })
    const attemptItems = (attempts.structuredContent as { items: Array<Record<string, unknown>> })
      .items
    expect(attemptItems.length).toBeGreaterThan(0)
    expect(attemptItems[0].step_path).toBeTruthy()
    await client.close()
  })
})

describe('engine package assets', () => {
  interface Bundle {
    version: string
    hash: string
    files: Record<string, string>
  }

  const assetURL = (): string => `${base}/v1/packages/assets`

  async function bundle(): Promise<Bundle> {
    const response = await fetch(assetURL(), { headers: auth() })
    expect(response.status).toBe(200)
    return (await response.json()) as Bundle
  }

  it('requires the bearer token', async () => {
    const denied = await fetch(assetURL())
    expect(denied.status).toBe(401)
    expect(denied.headers.get('etag')).toBeNull()
    expect(((await denied.json()) as { error: { code: string } }).error.code).toBe('unauthorized')
  })

  it('serves the bundled std packages and default config as text', async () => {
    const body = await bundle()
    expect(body.version).toBe('0.1.0')
    expect(body.hash).toMatch(/^[0-9a-f]{64}$/)

    const names = Object.keys(body.files)
    expect(names).toEqual(
      expect.arrayContaining([
        'std/software/index.yml',
        'std/maintenance/pipelines/rebuild.yml',
        'std/maintenance/scripts/build.yml',
        'std/content/agents/draft.md',
        'std/session/index.yml',
        'std/session/wrappers/worktree.yml',
        'std/session/agents/resolve_conflicts.md',
        'default/index.yml',
        'default/routers/classifier.md',
      ])
    )
    expect(body.files['default/index.yml']).toContain('imports:')
    expect(body.files['default/index.yml']).toContain('wrap: std:session/worktree')
    expect(body.files['std/maintenance/index.yml']).toContain('entry:')
    expect(body.files['std/session/wrappers/worktree.yml']).toContain('workspace:')

    // Bounded, text-only, and rooted in the two bundled directories.
    expect(names.length).toBeLessThan(500)
    expect(Buffer.byteLength(JSON.stringify(body.files))).toBeLessThan(4_000_000)
    expect(names.every((name) => name.startsWith('std/') || name.startsWith('default/'))).toBe(true)
    expect(names.every((name) => /^[A-Za-z0-9_.\-/]+$/.test(name))).toBe(true)
    expect(Object.values(body.files).every((text) => !text.includes('\u0000'))).toBe(true)
  })

  it('hashes the same bundle on every call', async () => {
    const first = await bundle()
    const second = await bundle()
    expect(second.hash).toBe(first.hash)
    expect(second.files).toEqual(first.files)
    expect(Object.keys(second.files)).toEqual(Object.keys(first.files))
  })

  it('answers a matching If-None-Match with 304', async () => {
    const first = await bundle()
    const etag = `"${first.hash}"`
    const response = await fetch(assetURL(), { headers: auth() })
    expect(response.headers.get('etag')).toBe(etag)

    const cached = await fetch(assetURL(), { headers: auth({ 'if-none-match': etag }) })
    expect(cached.status).toBe(304)
    expect(cached.headers.get('etag')).toBe(etag)
    expect(await cached.text()).toBe('')

    const weak = await fetch(assetURL(), { headers: auth({ 'if-none-match': `W/${etag}` }) })
    expect(weak.status).toBe(304)

    const stale = await fetch(assetURL(), { headers: auth({ 'if-none-match': '"stale"' }) })
    expect(stale.status).toBe(200)
  })

  it('takes no path input, so no outside file can be requested', async () => {
    const body = await bundle()
    const names = Object.keys(body.files)
    expect(names.some((name) => name.includes('..') || name.startsWith('/'))).toBe(false)
    expect(names).not.toContain('package.json')
    expect(names.some((name) => name.includes('src/'))).toBe(false)

    const text = JSON.stringify(body.files)
    expect(text).not.toContain('"name": "clara"')
    expect(text).not.toContain('pnpm-lock')

    for (const path of [
      '/v1/packages/assets/..%2F..%2Fpackage.json',
      '/v1/packages/assets/std/software/index.yml',
      '/v1/packages/assets/../../../etc/passwd',
    ]) {
      const response = await fetch(`${base}${path}`, { headers: auth() })
      expect(response.status).toBe(404)
    }

    const withQuery = await fetch(`${assetURL()}?path=../package.json&file=/etc/passwd`, {
      headers: auth(),
    })
    expect(withQuery.status).toBe(200)
    expect((await withQuery.json()) as Bundle).toEqual(body)
  })

  it('reports missing assets instead of failing open', () => {
    expect(readEngineAssetBundle({})).toBeUndefined()
    expect(
      readEngineAssetBundle({
        stdDir: join(tmpdir(), 'clara-missing-std'),
        defaultDir: join(tmpdir(), 'clara-missing-default'),
      })
    ).toBeUndefined()
  })
})
