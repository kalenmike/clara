import { describe, expect, it } from 'vitest'
import { threadModelState } from './thread-model'

describe('threadModelState', () => {
  it('treats an absent model as missing', () => {
    expect(threadModelState(undefined, false)).toBe('missing')
  })

  it('treats a partial model reference as missing', () => {
    expect(threadModelState({ id: '', providerID: 'opencode' }, false)).toBe('missing')
    expect(threadModelState({ id: 'gpt-5', providerID: '' }, false)).toBe('missing')
  })

  it('treats a complete visible model as ready', () => {
    expect(threadModelState({ id: 'gpt-5', providerID: 'opencode' }, false)).toBe('ready')
  })

  it('reports a hidden model after its reference is complete', () => {
    expect(threadModelState({ id: 'gpt-5', providerID: 'opencode' }, true)).toBe('hidden')
  })
})
