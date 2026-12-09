import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  compileRun,
  defaultConfigPath,
  findNode,
  loadCatalog,
  Runtime,
  Store,
  type CompiledNode,
  type RoutingOverrides,
} from '../src/index.ts'

const config = defaultConfigPath()
if (!config) throw new Error('bundled default config is missing')

const buildFeature =
  'orchestration/route-software-development/2-work/1-body/route-feature/4-build_feature'
const reconcileConflict =
  'orchestration/route-software-development/2-work/2-reconcile/on_failure/1-resolve_conflicts'

function node(root: CompiledNode, path: string): CompiledNode {
  const found = findNode(root, path)
  if (!found) throw new Error(`missing compiled node ${path}`)
  return found
}

function temporaryPackage(): { dir: string; config: string } {
  const dir = mkdtempSync(join(tmpdir(), 'clara-routing-'))
  const path = join(dir, 'index.yml')
  writeFileSync(
    path,
    [
      'id: temp',
      'name: Temp',
      'version: 1',
      'entry: main',
      'pipelines:',
      '  main:',
      '    steps:',
      '      - name: one',
      '        type: agent',
      '        prompt: one',
      '      - name: two',
      '        type: agent',
      '        prompt: two',
      '        model: explicit-model',
      '        provider: explicit-provider',
    ].join('\n')
  )
  return { dir, config: path }
}

describe('routing inheritance', () => {
  it('inherits workspace defaults into every agent and router leaf', () => {
    const catalog = loadCatalog(config)
    const routing: RoutingOverrides = {
      workspace: { adapter: 'opencode', provider: 'workspace-provider', model: 'workspace-model' },
    }
    const run = compileRun(catalog, undefined, routing)
    const leaf = node(run.root, buildFeature)
    expect(leaf).toMatchObject({
      adapter: 'opencode',
      provider: 'workspace-provider',
      model: 'workspace-model',
      requires: { adapter: 'opencode' },
      routingSource: { adapter: 'workspace', provider: 'workspace', model: 'workspace' },
    })
  })

  it('lets a step default beat workspace defaults without replacing explicit YAML', () => {
    const { dir, config: path } = temporaryPackage()
    try {
      const catalog = loadCatalog(path)
      const routing: RoutingOverrides = {
        workspace: {
          adapter: 'opencode',
          provider: 'workspace-provider',
          model: 'workspace-model',
        },
        steps: { 'temp/main/1-one': { provider: 'step-provider', model: 'step-model' } },
      }
      const run = compileRun(catalog, 'temp/main', routing)
      const one = node(run.root, 'temp/main/1-one')
      const two = node(run.root, 'temp/main/2-two')
      expect(one).toMatchObject({
        adapter: 'opencode',
        provider: 'step-provider',
        model: 'step-model',
        routingSource: { adapter: 'workspace', provider: 'step-default', model: 'step-default' },
      })
      expect(two).toMatchObject({
        adapter: 'opencode',
        provider: 'explicit-provider',
        model: 'explicit-model',
        routingSource: { adapter: 'workspace', provider: 'step', model: 'step' },
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps package defaults in the session wrapper recovery agents', () => {
    const catalog = loadCatalog(config)
    const software = catalog.packages.find((pkg) => pkg.manifest.id === 'software')
    if (!software) throw new Error('software package is missing')
    software.manifest.defaults = {
      ...(software.manifest.defaults ?? {}),
      adapter: 'software-adapter',
      provider: 'software-provider',
      model: 'software-model',
    }
    const run = compileRun(catalog)
    const leaf = node(run.root, reconcileConflict)
    expect(leaf).toMatchObject({
      adapter: 'software-adapter',
      provider: 'software-provider',
      model: 'software-model',
      requires: { adapter: 'software-adapter' },
      routingSource: {
        adapter: 'package',
        provider: 'package',
        model: 'package',
      },
    })
  })
})

describe('routing settings', () => {
  it('stores, replaces, and clears scoped selections', () => {
    const store = new Store(':memory:')
    try {
      store.setRouting('/tmp/work', 'workspace', '/tmp/work', {
        adapter: 'opencode',
        provider: 'p',
        model: 'm',
      })
      expect(store.routing('/tmp/work')).toMatchObject([
        {
          scope_type: 'workspace',
          scope_id: '/tmp/work',
          adapter: 'opencode',
          provider: 'p',
          model: 'm',
        },
      ])
      store.setRouting('/tmp/work', 'step', 'run/step', { model: 'step-model' })
      expect(store.routing('/tmp/work')).toHaveLength(2)
      store.setRouting('/tmp/work', 'workspace', '/tmp/work', {})
      expect(store.routing('/tmp/work')).toMatchObject([{ scope_type: 'step' }])
    } finally {
      store.db.close()
    }
  })

  it('records the model the harness actually used on the attempt', () => {
    const { dir, config: path } = temporaryPackage()
    const store = new Store(':memory:')
    try {
      const runtime = new Runtime({ store, configPath: path })
      const started = runtime.start({
        prompt: 'one',
        workspace: dir,
        target: 'temp/main',
      })
      const work = started.work[0]
      if (!work) throw new Error('expected a work order')
      runtime.complete(Number(started.run.id), work.step_path, work.work_token, 'ok', {
        turns: 1,
        tokens: 10,
        model: 'actual-model',
        provider: 'actual-provider',
      })
      expect(runtime.attempts(Number(started.run.id), work.step_path)).toMatchObject([
        {
          status: 'done',
          turns: 1,
          tokens: 10,
          model: 'actual-model',
          provider: 'actual-provider',
        },
      ])
    } finally {
      store.db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('applies persisted workspace routing to the first work order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-routing-run-'))
    const store = new Store(':memory:')
    try {
      const runtime = new Runtime({ store, configPath: config })
      runtime.setRouting(dir, 'workspace', dir, {
        adapter: 'opencode',
        provider: 'runtime-provider',
        model: 'runtime-model',
      })
      const started = runtime.start({
        prompt: 'Write a short poem',
        workspace: dir,
        capabilities: ['agent'],
        origin: { harness: 'opencode', workspace: dir, machine: 'test' },
      })
      expect(started.work[0]).toMatchObject({
        adapter: 'opencode',
        provider: 'runtime-provider',
        model: 'runtime-model',
      })
    } finally {
      store.db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
