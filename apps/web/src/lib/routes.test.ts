import { describe, expect, it } from 'vitest'
import { isSpaceHomePath, isThreadPathFor, spaceHomeOrChatPath, spaceHomePath } from './routes'

describe('spaceHomePath', () => {
  it('encodes the project ID', () => {
    expect(spaceHomePath('s/a b')).toBe('/s/s%2Fa%20b')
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
