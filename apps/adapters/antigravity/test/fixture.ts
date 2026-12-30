import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { vi } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import { AcpControl } from '../src/acp/control.ts'
import { ANTIGRAVITY_CAPABILITIES } from '../src/capabilities.ts'
import { CatalogService } from '../src/catalog.ts'
import type { AntigravityConfig } from '../src/config.ts'
import { probeAntigravity } from '../src/discover.ts'
import { EventBus } from '@clara/adapter-runtime'
import { createAdapterApp } from '../src/handler.ts'
import { AntigravityRuntime } from '../src/runtime.ts'
import { ThreadStore } from '../src/store.ts'
import { ThreadService } from '../src/threads.ts'

export const fake = fileURLToPath(new URL('./fake-agy.mjs', import.meta.url))

export function fixture(overrides: AntigravityConfig = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'clara-antigravity-')))
  const project = join(root, 'project')
  mkdirSync(project)
  process.env.FAKE_AGY_HOME = root
  const config: AntigravityConfig = { agyPath: fake, ...overrides }
  const events: ClaraEvent[] = []
  const bus = new EventBus()
  bus.subscribe((event) => events.push(event))
  const statePath = join(root, 'threads.json')

  /** Everything one adapter process holds; a second call acts as a restart. */
  const start = () => {
    const store = new ThreadStore(statePath)
    const control = new AcpControl(fake, join(root, 'control'))
    const threads = new ThreadService({
      config,
      binary: fake,
      control,
      store,
      version: '0.1.0',
      publish: (event) => bus.publish(event),
    })
    const runtime = new AntigravityRuntime(config, fake, threads, store, bus)
    const catalog = new CatalogService(fake, control, store)
    const app = createAdapterApp({
      threads,
      runtime,
      catalog,
      events: bus,
      probe: () => probeAntigravity(config),
      info: {
        protocol: 2,
        adapter: { name: 'antigravity', version: '0.1.0' },
        harness: { kind: 'antigravity', version: '1.6.4' },
        capabilities: ANTIGRAVITY_CAPABILITIES,
      },
    })
    const close = async () => {
      await Promise.all([runtime.close(), control.close()])
    }
    return { threads, runtime, catalog, app, close }
  }

  const lines = (name: string): string[] => {
    const path = join(root, name)
    return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : []
  }
  const count = (type: ClaraEvent['type']) => events.filter((event) => event.type === type).length
  /** Wait until the thread has gone idle `times` times. */
  const idle = (times = 1) =>
    vi.waitFor(
      () => {
        if (count('thread.idle') < times) throw new Error('still running')
      },
      { timeout: 10_000, interval: 10 }
    )
  const types = () => events.map((event) => event.type)
  return { root, project, statePath, events, start, lines, count, idle, types }
}
