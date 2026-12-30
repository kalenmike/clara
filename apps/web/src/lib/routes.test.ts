import { describe, expect, it } from 'vitest'
import {
  isSpaceHomePath,
  isThreadPathFor,
  returnRoutePath,
  spaceHomeOrChatPath,
  spaceHomePath,
  threadPath,
} from './routes'

describe('spaceHomePath', () => {
  it('encodes the project ID', () => {
    expect(spaceHomePath('s/a b')).toBe('/s/s%2Fa%20b')
  })
})

describe('threadPath', () => {
  it('encodes both IDs', () => {
    expect(threadPath('s/a b', 'thread/1')).toBe('/s/s%2Fa%20b/t/thread%2F1')
  })
})

describe('spaceHomeOrChatPath', () => {
  it('returns the space start view when the space is known', () => {
    expect(spaceHomeOrChatPath('s_123')).toBe('/s/s_123')
  })

  it('returns the chat start view without a space', () => {
    expect(spaceHomeOrChatPath(null)).toBe('/')
    expect(spaceHomeOrChatPath(undefined)).toBe('/')
    expect(spaceHomeOrChatPath('')).toBe('/')
  })
})

describe('isSpaceHomePath', () => {
  it('matches a Space start view with or without a trailing slash', () => {
    expect(isSpaceHomePath('/s/s_123')).toBe(true)
    expect(isSpaceHomePath('/s/s_123/')).toBe(true)
  })

  it('does not match thread or other routes', () => {
    expect(isSpaceHomePath('/')).toBe(false)
    expect(isSpaceHomePath('/s/s_123/t/thread-1')).toBe(false)
    expect(isSpaceHomePath('/settings/spaces/s_123')).toBe(false)
  })
})

describe('isThreadPathFor', () => {
  it('matches the encoded thread route with or without a trailing slash', () => {
    expect(isThreadPathFor('/s/s%2Fa%20b/t/thread-1', 's/a b', 'thread-1')).toBe(true)
    expect(isThreadPathFor('/s/project-1/t/thread-1/', 'project-1', 'thread-1')).toBe(true)
  })

  it('rejects another thread, another Space, and non-thread routes', () => {
    expect(isThreadPathFor('/s/project-1/t/thread-2', 'project-1', 'thread-1')).toBe(false)
    expect(isThreadPathFor('/s/project-2/t/thread-1', 'project-1', 'thread-1')).toBe(false)
    expect(isThreadPathFor('/s/project-1', 'project-1', 'thread-1')).toBe(false)
    expect(isThreadPathFor('/settings', 'project-1', 'thread-1')).toBe(false)
  })

  it('treats malformed encoding as not matching', () => {
    expect(isThreadPathFor('/s/%E0%A4%A/t/thread-1', 's/a', 'thread-1')).toBe(false)
  })
})

describe('returnRoutePath', () => {
  it('returns the chat route carried in history state', () => {
    expect(returnRoutePath({ from: '/s/space-1/t/thread-1' })).toBe('/s/space-1/t/thread-1')
    expect(returnRoutePath({ from: '/s/space-1?tab=files#summary' })).toBe(
      '/s/space-1?tab=files#summary'
    )
    expect(returnRoutePath({ from: '/' })).toBe('/')
  })

  it('falls back to chat without valid chat state', () => {
    expect(returnRoutePath(null)).toBe('/')
    expect(returnRoutePath(undefined)).toBe('/')
    expect(returnRoutePath({})).toBe('/')
    expect(returnRoutePath({ from: 42 })).toBe('/')
    expect(returnRoutePath({ from: 'https://example.com/s/space-1' })).toBe('/')
    expect(returnRoutePath({ from: '//example.com/s/space-1' })).toBe('/')
    expect(returnRoutePath({ from: '/running' })).toBe('/')
    expect(returnRoutePath({ from: '/settings' })).toBe('/')
  })

  it('uses the provided remembered chat route when state is missing or invalid', () => {
    const fallback = '/s/space-1/t/thread-1'
    expect(returnRoutePath(null, fallback)).toBe(fallback)
    expect(returnRoutePath({}, fallback)).toBe(fallback)
    expect(returnRoutePath({ from: '/running' }, fallback)).toBe(fallback)
  })

  it('prefers valid history state over the remembered route', () => {
    expect(returnRoutePath({ from: '/s/space-2' }, '/s/space-1/t/thread-1')).toBe('/s/space-2')
  })

  it('ignores an invalid fallback route', () => {
    expect(returnRoutePath(null, '/settings')).toBe('/')
    expect(returnRoutePath(null, 'https://example.com')).toBe('/')
  })
})
