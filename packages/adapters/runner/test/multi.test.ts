import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMultiRunner } from '../src/multi.ts'
import type { Runner } from '../src/loop.ts'
import type { RunnerConfig, RunnerStatus } from '../src/types.ts'

let root: string
let alpha: string
let beta: string
let gamma: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-multi-runner-'))
  alpha = join(root, 'alpha')
  beta = join(root, 'beta')
  gamma = join(root, 'gamma')
  for (const path of [alpha, beta, gamma]) {
    // A real directory is required because the runner skips paths that do not exist.
    mkdirSync(path)
  }
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const quiet = { info: () => {}, warn: () => {}, error: () => {} }

class FakeRunner implements Runner {
  readonly id: string
  readonly workspace: string
  readonly config: RunnerConfig
  started = false
  stopped = false

  constructor(config: RunnerConfig) {
    this.config = config
    this.id = config.id ?? 'fake'
    this.workspace = config.workspace
  }

  async start(): Promise<void> {
    this.started = true
  }

  async stop(): Promise<void> {
    this.stopped = true
  }

  async execute(): Promise<void> {}

  async once(): Promise<number> {
    return 0
  }

  status(): RunnerStatus {
    return {
      id: this.id,
      workspace: this.workspace,
      registered: this.started && !this.stopped,
      active: 1,
      completed: 2,
      failed: this.stopped ? 1 : 0,
    }
  }
}

function harness(workspaces: Array<{ path: string; concurrency?: number }>) {
  const created: FakeRunner[] = []
  const runner = createMultiRunner({
    url: 'http://127.0.0.1:1',
    token: 'token',
    runnerId: 'runner-process-1',
    logger: quiet,
    workspaces,
    createRunner: (config) => {
      const fake = new FakeRunner(config)
      created.push(fake)
      return fake
    },
  })
  return { runner, created }
}

describe('createMultiRunner', () => {
  it('starts one run per workspace under a shared runner identity', async () => {
    const { runner, created } = harness([{ path: alpha }, { path: beta }])
    await runner.start()

    expect(created).toHaveLength(2)
    expect(created.map((entry) => entry.workspace).sort()).toEqual([alpha, beta].sort())
    expect(created.every((entry) => entry.config.runnerId === 'runner-process-1')).toBe(true)
    expect(created.every((entry) => entry.id.startsWith('runner-process-1:'))).toBe(true)
  })

  it('reuses unchanged workspaces and swaps only the difference', async () => {
    const { runner, created } = harness([{ path: alpha }, { path: beta }])
    await runner.start()
    const [firstAlpha, firstBeta] = created

    await runner.setWorkspaces([{ path: alpha }, { path: gamma }])

    expect(firstAlpha?.stopped).toBe(false)
    expect(firstBeta?.stopped).toBe(true)
    expect(created).toHaveLength(3)
    expect(created[2]?.workspace).toBe(gamma)
  })

  it('restarts a workspace when its concurrency changes', async () => {
    const { runner, created } = harness([{ path: alpha }])
    await runner.start()

    await runner.setWorkspaces([{ path: alpha, concurrency: 4 }])

    expect(created).toHaveLength(2)
    expect(created[0]?.stopped).toBe(true)
    expect(created[1]?.config.concurrency).toBe(4)
  })

  it('skips a workspace that does not exist on this machine', async () => {
    const missing = join(root, 'missing')
    const { runner, created } = harness([{ path: alpha }, { path: missing }])
    await runner.start()

    expect(created.map((entry) => entry.workspace)).toEqual([alpha])
  })

  it('aggregates status and stops every child', async () => {
    const { runner, created } = harness([{ path: alpha }, { path: beta }])
    await runner.start()

    const status = runner.status()
    expect(status.workspaces).toHaveLength(2)
    expect(status.active).toBe(2)
    expect(status.completed).toBe(4)

    await runner.stop()
    expect(created.every((entry) => entry.stopped)).toBe(true)
    expect(runner.status().workspaces).toEqual([])
  })
})
