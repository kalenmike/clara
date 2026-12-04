import { describe, expect, it } from 'vitest'
import { projectHomeOrChatPath, projectHomePath } from './routes'

describe('projectHomePath', () => {
  it('encodes the project ID', () => {
    expect(projectHomePath('p/a b')).toBe('/p/p%2Fa%20b')
  })
})

describe('projectHomeOrChatPath', () => {
  it('returns the project start view when the project is known', () => {
    expect(projectHomeOrChatPath('p_123')).toBe('/p/p_123')
  })

  it('returns the chat start view without a project', () => {
    expect(projectHomeOrChatPath(null)).toBe('/')
    expect(projectHomeOrChatPath(undefined)).toBe('/')
    expect(projectHomeOrChatPath('')).toBe('/')
    expect(projectHomeOrChatPath('global')).toBe('/')
  })
})
