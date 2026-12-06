import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { binaryLinkPath } from '@clara/release'
import {
  loginServiceExecPath,
  refreshLoginService,
  refreshServicePlan,
} from '../src/service-manager/refresh.ts'
import type { ServiceOptions, ServicePaths, ServicePlan } from '../src/service-manager/types.ts'

let root: string
let paths: ServicePaths
let options: ServiceOptions

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-refresh-'))
  paths = {
    homeDir: root,
    configDir: join(root, '.config', 'clara'),
    dataDir: join(root, '.local', 'share', 'clara'),
    cacheDir: join(root, '.cache', 'clara'),
    logDir: join(root, '.local', 'share', 'clara', 'logs'),
  }
  options = { ...paths, execPath: binaryLinkPath('clara', join(root, '.local', 'bin')) }
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('login service command', () => {
  it('prefers the stable launcher when it exists', () => {
    const binDir = join(root, '.local', 'bin')
    const launcher = binaryLinkPath('clara', binDir)
    expect(loginServiceExecPath({ binDir, exists: (path) => path === launcher })).toBe(launcher)
  })

  it('falls back to the active command when no launcher exists', () => {
    expect(
      loginServiceExecPath({
        binDir: join(root, '.local', 'bin'),
        fallback: '/versions/0.2.0/clara',
        exists: () => false,
      })
    ).toBe('/versions/0.2.0/clara')
  })

  it('prefers the copied Windows executable for the scheduled task', () => {
    const binDir = join(root, '.local', 'bin')
    const executable = join(binDir, 'clara.exe')
    const shim = join(binDir, 'clara.cmd')
    expect(
      loginServiceExecPath({
        binDir,
        platform: 'win32',
        exists: (path) => path === executable || path === shim,
      })
    ).toBe(executable)
  })

  it('uses the Windows launcher shim when the executable is missing', () => {
    const binDir = join(root, '.local', 'bin')
    const shim = join(binDir, 'clara.cmd')
    expect(
      loginServiceExecPath({
        binDir,
        platform: 'win32',
        exists: (path) => path === shim,
      })
    ).toBe(shim)
  })
})

describe('login service refresh plans', () => {
  it('rewrites the systemd unit without starting another supervisor', () => {
    const plan = refreshServicePlan('systemd', options)
    const unit = plan.writes[0]?.content ?? ''
    expect(unit).toContain(`ExecStart=${options.execPath} __supervise`)
    expect(unit).not.toContain('versions')
    expect(plan.actions.map((action) => action.args.join(' '))).toEqual([
      '--user daemon-reload',
      '--user enable clara.service',
    ])
  })

  it('rewrites the launch agent and unloads the old job before a restart', () => {
    const plan = refreshServicePlan('launchd', options)
    expect(plan.writes[0]?.content).toContain(options.execPath)
    expect(plan.actions).toEqual([
      { command: 'launchctl', args: ['unload', expect.any(String)], allowFailure: true },
    ])
    expect(refreshServicePlan('launchd', options, { detach: false }).actions).toEqual([])
  })

  it('rewrites the Windows task without running it', () => {
    const plan = refreshServicePlan('task-scheduler', options)
    const command = plan.actions.map((action) => action.args.join(' ')).join('\n')
    expect(command).toContain('/Create')
    expect(command).toContain(options.execPath)
    expect(command).not.toContain('/Run')
  })
})

describe('refreshLoginService', () => {
  it('rewrites an installed service to the stable launcher', () => {
    const binDir = join(root, '.local', 'bin')
    const launcher = binaryLinkPath('clara', binDir)
    let applied: ServicePlan | undefined

    const result = refreshLoginService({
      paths,
      kind: 'systemd',
      installed: true,
      binDir,
      exists: (path) => path === launcher,
      apply: (plan) => {
        applied = plan
        return { actions: [], errors: [] }
      },
    })

    expect(result).toEqual({
      kind: 'systemd',
      installed: true,
      changed: true,
      execPath: launcher,
      errors: [],
    })
    expect(applied?.writes[0]?.content).toContain(`ExecStart=${launcher} __supervise`)
  })

  it('refreshes to the installed binary when no launcher exists', () => {
    const binary = '/versions/0.2.0/clara'
    let applied: ServicePlan | undefined

    const result = refreshLoginService({
      paths,
      kind: 'xdg-autostart',
      installed: true,
      fallbackExecPath: binary,
      exists: () => false,
      apply: (plan) => {
        applied = plan
        return { actions: [], errors: [] }
      },
    })

    expect(result.execPath).toBe(binary)
    expect(applied?.writes[0]?.content).toContain(`Exec=${binary} __supervise`)
  })

  it('refreshes the Windows task with the copied executable', () => {
    const binDir = join(root, '.local', 'bin')
    const executable = join(binDir, 'clara.exe')
    let applied: ServicePlan | undefined

    const result = refreshLoginService({
      paths,
      kind: 'task-scheduler',
      installed: true,
      platform: 'win32',
      binDir,
      exists: (path) => path === executable,
      apply: (plan) => {
        applied = plan
        return { actions: [], errors: [] }
      },
    })

    const command = applied?.actions.map((action) => action.args.join(' ')).join('\n') ?? ''
    expect(result.execPath).toBe(executable)
    expect(command).toContain('/Create')
    expect(command).toContain(executable)
    expect(command).not.toContain('/Run')
  })

  it('leaves hosts without a login service alone', () => {
    const result = refreshLoginService({ paths, kind: 'systemd', installed: false })
    expect(result).toEqual({ kind: 'systemd', installed: false, changed: false, errors: [] })
  })
})
