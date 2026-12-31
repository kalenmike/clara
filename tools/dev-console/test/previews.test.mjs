import { describe, expect, it } from 'vitest'
import { PreviewError, PreviewStore } from '../src/previews.mjs'

function fixture(now = 1_000) {
  const store = new PreviewStore({ now: () => now, ttlMs: 1_000, createID: () => 'preview-1' })
  const entry = store.create({
    actionID: 'clara.stop',
    params: { a: '1', b: '2' },
    command: 'clara stop',
    effects: 'Stops Clara.',
  })
  return { store, entry }
}

describe('preview store', () => {
  it('binds a preview to its action and exact parameters', () => {
    const { store } = fixture()
    expect(store.require('preview-1', 'clara.stop', { b: '2', a: '1' }).command).toBe('clara stop')
    expect(() => store.require('preview-1', 'clara.start', { a: '1', b: '2' })).toThrow(
      PreviewError
    )
    expect(() => store.require('preview-1', 'clara.stop', { a: '1', b: '3' })).toThrow(PreviewError)
  })

  it('can be used only once and expires', () => {
    const { store } = fixture()
    store.consume('preview-1')
    expect(() => store.require('preview-1', 'clara.stop', { a: '1', b: '2' })).toThrow(
      /already used/
    )

    let now = 1_000
    const expiring = new PreviewStore({ now: () => now, ttlMs: 100, createID: () => 'p2' })
    expiring.create({
      actionID: 'deploy.web',
      params: {},
      command: 'pnpm task deploy web',
      effects: 'Deploys.',
    })
    now = 1_100
    expect(() => expiring.require('p2', 'deploy.web', {})).toThrow(/expired/)
  })
})
