import { describe, expect, it } from 'vitest'
import { remoteName } from '@/features/git/remote-name'

describe('remoteName', () => {
  it.each([
    ['git@github.com:kalenmike/clara.git', 'kalenmike/clara'],
    ['https://github.com/kalenmike/clara.git', 'kalenmike/clara'],
    ['https://github.com/kalenmike/clara/', 'kalenmike/clara'],
    ['ssh://git@example.com:2222/team/app.git', 'team/app'],
    ['git@gitlab.com:group/sub/app.git', 'sub/app'],
    ['/srv/git/app.git', 'git/app'],
    ['origin', 'origin'],
  ])('shortens %s to %s', (url, name) => {
    expect(remoteName(url)).toBe(name)
  })
})
