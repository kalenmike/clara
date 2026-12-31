import { describe, expect, it } from 'vitest'
import {
  ActionInputError,
  buildCommand,
  buildPreviewCommand,
  getAction,
  normalizeParams,
  publicActions,
} from '../src/catalog.mjs'

function command(id, input = {}, platform = 'linux') {
  const action = getAction(id, platform)
  return buildCommand(action, normalizeParams(action, input))
}

describe('action catalog', () => {
  it('delegates installs and deploys to existing tasks', () => {
    expect(command('cli.reinstall').args).toEqual(['task', 'cli', 'reinstall'])
    expect(command('desktop.reinstall', { host: true }).args).toEqual([
      'task',
      'desktop',
      'reinstall',
      '--host',
    ])
    expect(command('deploy.web').args).toEqual(['task', 'deploy', 'web'])
    expect(command('clara.service.stop', { service: 'panel' })).toEqual({
      command: 'clara',
      args: ['services', 'panel', 'stop'],
    })
    expect(command('registry.startBuild').args).toEqual(['task', 'registry', '--build-only', 'all'])
    expect(command('registry.rebuild').args).toEqual(['task', 'registry', '--build-only', 'all'])
    expect(getAction('registry.startBuild')).toMatchObject({
      runMode: 'job',
      cancellable: true,
      followUp: 'registry.start',
    })
    expect(command('registry.start').args).toEqual(['task', 'registry'])
  })

  it('builds release commands and previews without a shell', () => {
    const bump = command('release.create', { channel: 'cli', bump: 'minor', version: '' })
    expect(bump.args).toEqual(['task', 'release', 'cli', 'minor'])

    const exact = getAction('release.create')
    const exactParams = normalizeParams(exact, {
      channel: 'desktop',
      bump: 'patch',
      version: '2.0.0',
    })
    expect(buildCommand(exact, exactParams).args).toEqual([
      'task',
      'release',
      'desktop',
      '--version',
      '2.0.0',
    ])
    expect(buildPreviewCommand(exact, exactParams).args).toEqual([
      'task',
      'release',
      'desktop',
      '--version',
      '2.0.0',
      '--dry-run',
    ])
  })

  it('maps adapter shared-code choices to explicit flags', () => {
    expect(
      command('release.adapters', { kind: 'claude', bump: 'patch', shared: 'all', version: '' })
        .args
    ).toEqual(['task', 'release', 'adapters', 'claude', 'patch', '--yes'])
    expect(
      command('release.adapters', { kind: 'all', bump: 'patch', shared: 'selected', version: '' })
        .args
    ).toEqual(['task', 'release', 'adapters', 'patch', '--shared=selected'])
    expect(
      command('release.adapters', { kind: 'all', bump: 'patch', shared: 'auto', version: '' }).args
    ).toEqual(['task', 'release', 'adapters', 'patch'])
  })

  it('rejects unknown parameters, bad selects, and unsafe versions', () => {
    const action = getAction('release.create')
    expect(() => normalizeParams(action, { channel: 'cli', shell: 'rm -rf /' })).toThrow(
      ActionInputError
    )
    expect(() => normalizeParams(action, { channel: 'nope' })).toThrow(/must be one of/)
    expect(() => normalizeParams(action, { channel: 'cli', version: '1.2.3; whoami' })).toThrow(
      /semver/
    )
    expect(() => normalizeParams(action, { channel: 'all', version: '1.2.3' })).toThrow(
      /single channel/
    )
    expect(() =>
      normalizeParams(getAction('release.adapters'), {
        kind: 'all',
        bump: 'patch',
        shared: 'auto',
        version: '1.2.3',
      })
    ).toThrow(/one adapter kind/)
  })

  it('hides platform-specific actions elsewhere and never exposes hidden fields', () => {
    expect(publicActions('darwin').some((action) => action.id === 'desktop.reinstall')).toBe(false)
    expect(publicActions('linux').some((action) => action.id === 'desktop.reinstall')).toBe(true)
    const serialized = JSON.stringify(publicActions('linux'))
    expect(serialized).not.toContain('previewMode')
    expect(serialized).not.toContain('command:')
  })
})
