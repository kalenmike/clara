import { describe, expect, it } from 'vitest'
import { isSpaceHomePath, spaceHomeOrChatPath, spaceHomePath } from './routes'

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
