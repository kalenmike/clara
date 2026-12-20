import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { deviceLogPath, readDisabled, writeDisabled } from '@clara/runner'
import { afterEach, describe, expect, it } from 'vitest'
import { hubRunnerControlPath, writeHubRunnerControl } from '../src/runner/hub-control.ts'
import { resolvePaths } from '../src/paths.ts'
import {
  addRunnerWorkspace,
  disableRunnerWorkspace,
  runRunnerLogs,
  runRunnerStart,
  runRunnerStatus,
} from '../src/commands/runner.ts'

const roots: string[] = []
const touched = [
  'CLARA_CONFIG_DIR',
  'CLARA_DATA_DIR',
  'CLARA_CACHE_DIR',
  'CLARA_ENGINE_URL',
  'CLARA_ORCHESTRATION_URL',
  'CLARA_ENGINE_TOKEN',
  'CLARA_ORCHESTRATION_TOKEN',
  'CLARA_ENGINE_TOKEN_FILE',
  'CLARA_ORCHESTRATION_TOKEN_FILE',
  'CLARA_ENGINE_WORKSPACE',
  'CLARA_ORCHESTRATION_WORKSPACE',
  'CLARA_HOST_ACTION_LOCAL',
] as const
const original = new Map<string, string | undefined>()

function tempSetup(): {
  root: string
  paths: ReturnType<typeof resolvePaths>
  env: NodeJS.ProcessEnv
} {
  const root = mkdtempSync(join(tmpdir(), 'clara-runner-command-'))
  roots.push(root)
  const env = process.env
  env.CLARA_CONFIG_DIR = join(root, 'config')
  env.CLARA_DATA_DIR = join(root, 'data')
  env.CLARA_CACHE_DIR = join(root, 'cache')
  env.CLARA_HOST_ACTION_LOCAL = '1'
  env.CLARA_ENGINE_URL = 'http://127.0.0.1:1'
  env.CLARA_ENGINE_WORKSPACE = join(root, 'base')
  delete env.CLARA_ORCHESTRATION_URL
  delete env.CLARA_ENGINE_TOKEN
  delete env.CLARA_ORCHESTRATION_TOKEN
  delete env.CLARA_ENGINE_TOKEN_FILE
  delete env.CLARA_ORCHESTRATION_TOKEN_FILE
  delete env.CLARA_ORCHESTRATION_WORKSPACE
  mkdirSync(env.CLARA_CONFIG_DIR, { recursive: true })
  return { root, paths: resolvePaths(env), env }
}

function captureLog(): { lines: string[]; restore: () => void } {
  const lines: string[] = []
  const originalLog = console.log
  const originalError = console.error
  console.log = (...parts: unknown[]) => lines.push(parts.map(String).join(' '))
  console.error = (...parts: unknown[]) => lines.push(parts.map(String).join(' '))
  return {
    lines,
    restore: () => {
      console.log = originalLog
      console.error = originalError
    },
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const name of touched) {
    const value = original.get(name)
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  original.clear()
})

function rememberEnv(): void {
  for (const name of touched) original.set(name, process.env[name])
}

describe('runner control edits', () => {
  it('adds an explicit workspace and clears its disabled entry', () => {
    rememberEnv()
    const { root, paths, env } = tempSetup()
    const workspace = join(root, 'workspace')
    const other = join(root, 'other')
    const otherDisabled = join(root, 'disabled-still')
    writeHubRunnerControl(paths, { enabled: true, workspaces: [{ path: other }] }, env)
    writeDisabled(env, [workspace, otherDisabled])

    const control = addRunnerWorkspace(paths, workspace, env)

    expect(control.enabled).toBe(true)
    expect(control.workspaces.map((entry) => entry.path)).toEqual(
      expect.arrayContaining([resolve(workspace), resolve(other)])
    )
    expect(readDisabled(env)).toContain(resolve(otherDisabled))
    expect(readDisabled(env)).not.toContain(resolve(workspace))
  })

  it('keeps an explicit entry options when adding the same workspace again', () => {
    rememberEnv()
    const { root, paths, env } = tempSetup()
    const workspace = join(root, 'workspace')
    writeHubRunnerControl(
      paths,
      {
        enabled: true,
        workspaces: [{ path: workspace, concurrency: 4, labels: ['gpu'] }],
      },
      env
    )

    const control = addRunnerWorkspace(paths, workspace, env)

    expect(control.workspaces).toEqual([
      { path: resolve(workspace), concurrency: 4, labels: ['gpu'] },
    ])
  })

  it('disables one workspace without disabling the hub consumer', () => {
    rememberEnv()
    const { root, paths, env } = tempSetup()
    const workspace = join(root, 'workspace')
    const other = join(root, 'other')
    writeHubRunnerControl(
      paths,
      { enabled: true, workspaces: [{ path: workspace }, { path: other }] },
      env
    )

    const disabled = disableRunnerWorkspace(paths, workspace, env)
    const saved = JSON.parse(readFileSync(hubRunnerControlPath(paths, env), 'utf8')) as {
      enabled: boolean
      workspaces: { path: string }[]
    }

    expect(disabled).toBe(resolve(workspace))
    expect(saved.enabled).toBe(true)
    expect(saved.workspaces.map((entry) => entry.path)).toEqual([resolve(other)])
    expect(readDisabled(env)).toContain(resolve(workspace))
  })
})

describe('runner status', () => {
  it('reports hub and device state without an engine token', async () => {
    rememberEnv()
    const { root, paths, env } = tempSetup()
    const workspace = join(root, 'workspace')
    writeHubRunnerControl(
      paths,
      { enabled: false, workspaces: [{ path: workspace, concurrency: 2 }] },
      env
    )
    writeDisabled(env, [join(root, 'disabled')])

    const captured = captureLog()
    try {
      await expect(runRunnerStatus(['--json'])).resolves.toBe(0)
      const output = JSON.parse(captured.lines.join('\n')) as {
        engine: { url: string; reachable: boolean; error: string | null }
        hub: { enabled: boolean; base: string; wanted: { path: string }[] }
        managers: { supervisorPid: number | null; managerPid: number | null }
        device: {
          managed: unknown
          lock: unknown
          consumers: unknown[]
          desired: { path: string }[]
          disabled: string[]
          log: string
        }
        runners: unknown[]
      }
      expect(output.engine.reachable).toBe(false)
      expect(output.engine.error).toBe('no engine token')
      expect(output.hub).toEqual({
        enabled: false,
        base: resolve(join(root, 'base')),
        wanted: [{ path: resolve(workspace), concurrency: 2 }],
      })
      expect(output.managers).toEqual({ supervisorPid: null, managerPid: null })
      expect(output.device.managed).toBeNull()
      expect(output.device.lock).toBeNull()
      expect(output.device.consumers).toEqual([])
      expect(output.device.desired).toEqual([])
      expect(output.device.disabled).toEqual([resolve(join(root, 'disabled'))])
      expect(output.device.log).toBe(deviceLogPath(env))
      expect(output.runners).toEqual([])

      captured.lines.length = 0
      await expect(runRunnerStatus([])).resolves.toBe(0)
      const human = captured.lines.join('\n')
      expect(human).toContain('engine:')
      expect(human).toContain('hub:')
      expect(human).toContain('base:')
      expect(human).toContain('wanted:')
      expect(human).toContain('disabled:')
      expect(human).toContain('manager:')
      expect(human).toContain('device:')
      expect(human).toContain('consumers:')
      expect(human).toContain('desired:')
      expect(human).toContain('lock:')
      expect(human).toContain('log:')
    } finally {
      captured.restore()
    }
  })
})

describe('runner logs', () => {
  it('prints the device runner log tail without following', async () => {
    rememberEnv()
    const { paths, env } = tempSetup()
    mkdirSync(paths.logDir, { recursive: true })
    mkdirSync(join(env.CLARA_DATA_DIR ?? '', 'runner-managed'), { recursive: true })
    writeFileSync(deviceLogPath(env), 'one\ntwo\nthree\n')

    const captured = captureLog()
    try {
      await expect(runRunnerLogs(['--no-follow', '--tail', '2'])).resolves.toBe(0)
    } finally {
      captured.restore()
    }
    expect(captured.lines).toEqual(['two', 'three'])
  })
})

describe('runner start', () => {
  it('refuses to write the control when the engine is unreachable', async () => {
    rememberEnv()
    const { paths, env } = tempSetup()
    const captured = captureLog()
    try {
      await expect(runRunnerStart([])).resolves.toBe(1)
    } finally {
      captured.restore()
    }
    expect(captured.lines.join('\n')).toContain('The engine is not reachable')
    expect(existsSync(hubRunnerControlPath(paths, env))).toBe(false)
  })
})
