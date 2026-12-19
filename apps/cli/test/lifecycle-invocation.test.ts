import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { LifecycleItemResult } from '../src/lifecycle/result.ts'
import { resolvePaths } from '../src/paths.ts'
import { resolvePorts } from '../src/ports.ts'
import {
  supervisorEnv,
  supervisorInvocation,
  type RestartStackOptions,
} from '../src/service/lifecycle.ts'
import { restartInstalledStack } from '../src/service/restart.ts'
import { selfCommand } from '../src/self.ts'

const paths = resolvePaths({
  CLARA_CONFIG_DIR: '/tmp/clara-restart/config',
  CLARA_DATA_DIR: '/tmp/clara-restart/data',
  CLARA_CACHE_DIR: '/tmp/clara-restart/cache',
})
const ports = resolvePorts({})

describe('supervisorInvocation', () => {
  it('spawns an explicitly installed binary', () => {
    expect(supervisorInvocation(['hub', 'engine'], '/opt/clara/versions/0.2.0/clara')).toEqual({
      command: '/opt/clara/versions/0.2.0/clara',
      args: ['__supervise', '--services=hub,engine'],
    })
  })

  it('falls back to the running command when no binary is given', () => {
    expect(supervisorInvocation(['hub'])).toEqual(selfCommand(['__supervise', '--services=hub']))
  })
})

describe('supervisorEnv', () => {
  it('drops only the previous build asset paths under the install cache', () => {
    const assets = join(paths.cacheDir, 'assets', 'previous-build')
    const env = supervisorEnv(paths, {
      PATH: '/bin',
      CLARA_WEB_ASSETS_DIR: join(assets, 'web'),
      CLARA_PANEL_ASSETS_DIR: join(assets, 'panel'),
      CLARA_ENGINE_ASSETS_DIR: '/opt/custom/engine',
    })

    expect(env.PATH).toBe('/bin')
    expect(env.CLARA_WEB_ASSETS_DIR).toBeUndefined()
    expect(env.CLARA_PANEL_ASSETS_DIR).toBeUndefined()
    expect(env.CLARA_ENGINE_ASSETS_DIR).toBe('/opt/custom/engine')
  })
})

describe('restartInstalledStack', () => {
  it('restarts with the newly installed binary and reports success', async () => {
    const calls: (RestartStackOptions | string | undefined)[] = []
    const logs: string[] = []
    const binary = '/opt/clara/versions/0.2.0/clara'

    const outcome = await restartInstalledStack({
      paths,
      ports,
      binary,
      restart: async (_paths, _ports, options) => {
        calls.push(options)
        return 0
      },
      log: (message) => logs.push(message),
      error: () => undefined,
    })

    expect(outcome).toEqual({ code: 0, failures: [] })
    expect(calls).toEqual([{ binary, onFailure: expect.any(Function) }])
    expect(logs.join('\n')).toContain('Restarted the Clara stack.')
  })

  it('reports a failed restart instead of claiming success', async () => {
    const logs: string[] = []
    const errors: string[] = []

    const outcome = await restartInstalledStack({
      paths,
      ports,
      binary: '/opt/clara/versions/0.2.0/clara',
      restart: async () => 1,
      log: (message) => logs.push(message),
      error: (message) => errors.push(message),
    })

    expect(outcome).toEqual({ code: 1, failures: [] })
    expect(logs.join('\n')).not.toContain('Restarted the Clara stack.')
    expect(errors.join('\n')).toContain('did not restart')
    expect(errors.join('\n')).toContain('clara restart')
  })

  it('prints each unique failed lifecycle item before the generic guidance', async () => {
    const logs: string[] = []
    const errors: string[] = []
    const failures: LifecycleItemResult[] = [
      {
        kind: 'runner',
        name: 'hub',
        state: 'failed',
        desired: true,
        already: false,
        error: 'The engine is not reachable.',
      },
      {
        kind: 'runner',
        name: 'hub',
        state: 'failed',
        desired: true,
        already: false,
        error: 'The engine is not reachable.',
      },
      {
        kind: 'adapter',
        name: 'opencode',
        state: 'unreachable',
        desired: true,
        already: false,
      },
    ]

    const outcome = await restartInstalledStack({
      paths,
      ports,
      binary: '/opt/clara/versions/0.2.0/clara',
      restart: async (_paths, _ports, options) => {
        if (options && typeof options === 'object') options.onFailure?.(failures)
        return 1
      },
      log: (message) => logs.push(message),
      error: (message) => errors.push(message),
    })

    expect(outcome).toEqual({ code: 1, failures })
    const output = errors.join('\n')
    expect(output).toContain('runner hub: The engine is not reachable.')
    expect(output).toContain('adapter opencode: unreachable')
    expect(output).toContain('did not restart')
    expect(output).toContain('clara restart')
    expect(output.indexOf('runner hub:')).toBeLessThan(output.indexOf('did not restart'))
    expect(output.match(/runner hub: The engine is not reachable\./g)).toHaveLength(1)
  })
})
