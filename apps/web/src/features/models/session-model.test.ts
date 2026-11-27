import { describe, expect, it } from 'vitest'
import { sessionModelState } from './session-model'

describe('sessionModelState', () => {
  it('treats an absent model as missing', () => {
    expect(sessionModelState(undefined, false)).toBe('missing')
  })

  it('treats a partial model reference as missing', () => {
    expect(sessionModelState({ id: '', providerID: 'opencode' }, false)).toBe('missing')
    expect(sessionModelState({ id: 'gpt-5', providerID: '' }, false)).toBe('missing')
  })

  it('treats a complete visible model as ready', () => {
    expect(sessionModelState({ id: 'gpt-5', providerID: 'opencode' }, false)).toBe('ready')
  })

  it('reports a hidden model after its reference is complete', () => {
    expect(sessionModelState({ id: 'gpt-5', providerID: 'opencode' }, true)).toBe('hidden')
  })
})
