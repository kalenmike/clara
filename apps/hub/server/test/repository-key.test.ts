import { describe, expect, it } from 'vitest'
import { repositoryKey } from '../src/spaces/repository-key.ts'

const key = (remote: string, subpath?: string) =>
  repositoryKey({ remote, ...(subpath ? { subpath } : {}) })

describe('repositoryKey', () => {
  it('matches every form of the same remote', () => {
    for (const remote of [
      'https://github.com/Me/Demo.git',
      'https://github.com/me/demo/',
      'https://me:secret@github.com/me/demo.git',
      'git@github.com:me/demo.git',
      'ssh://git@github.com/me/demo',
      'ssh://git@ssh.github.com:443/me/demo.git',
    ]) {
      expect(key(remote), remote).toBe('github.com/me/demo')
    }
  })

  it('keeps forks, hosts, and folders of one repository apart', () => {
    expect(key('git@github.com:you/demo.git')).not.toBe(key('git@github.com:me/demo.git'))
    expect(key('git@example.com:me/demo.git')).not.toBe(key('git@github.com:me/demo.git'))
    expect(key('git@github.com:me/demo.git', 'apps/web')).toBe('github.com/me/demo#apps/web')
  })

  it('keeps case where the host may be case-sensitive', () => {
    expect(key('git@example.com:me/Demo.git')).not.toBe(key('git@example.com:me/demo.git'))
  })

  it('ignores remotes that only exist on one machine', () => {
    for (const remote of [
      '/srv/git/demo.git',
      '../demo',
      'file:///srv/git/demo.git',
      'C:\\git\\demo',
      'http://localhost:3000/me/demo.git',
      '',
    ]) {
      expect(key(remote), remote).toBeUndefined()
    }
    expect(repositoryKey(undefined)).toBeUndefined()
  })
})
