import { describe, expect, it } from 'vitest'
import { evaluateThreadView, threadViewRequest } from './thread-view'

describe('evaluateThreadView', () => {
  it('reports a visible landing even before the window reports focus', () => {
    expect(
      evaluateThreadView({
        token: 'thread:default',
        consumedToken: undefined,
        unread: true,
        visible: true,
        focused: false,
      })
    ).toEqual({ report: true, consumedToken: 'thread:default' })
  })

  it('waits for a hidden landing to become visible', () => {
    const hidden = evaluateThreadView({
      token: 'thread:default',
      consumedToken: undefined,
      unread: true,
      visible: false,
      focused: false,
    })
    expect(hidden).toEqual({ report: false, consumedToken: undefined })
    expect(
      evaluateThreadView({
        token: 'thread:default',
        consumedToken: hidden.consumedToken,
        unread: true,
        visible: true,
        focused: false,
      })
    ).toEqual({ report: true, consumedToken: 'thread:default' })
  })

  it('requires focus for a newer unread turn after landing', () => {
    const landed = evaluateThreadView({
      token: 'thread:default',
      consumedToken: undefined,
      unread: true,
      visible: true,
      focused: false,
    })
    expect(
      evaluateThreadView({
        token: 'thread:default',
        consumedToken: landed.consumedToken,
        unread: true,
        visible: true,
        focused: false,
      })
    ).toEqual({ report: false, consumedToken: 'thread:default' })
    expect(
      evaluateThreadView({
        token: 'thread:default',
        consumedToken: landed.consumedToken,
        unread: true,
        visible: true,
        focused: true,
      })
    ).toEqual({ report: true, consumedToken: 'thread:default' })
  })

  it('treats switching threads as a new landing', () => {
    expect(
      evaluateThreadView({
        token: 'thread-b:key-2',
        consumedToken: 'thread-a:key-1',
        unread: true,
        visible: true,
        focused: false,
      })
    ).toEqual({ report: true, consumedToken: 'thread-b:key-2' })
  })

  it('consumes the landing on a read thread so a later turn needs focus', () => {
    const read = evaluateThreadView({
      token: 'thread:key',
      consumedToken: undefined,
      unread: false,
      visible: true,
      focused: false,
    })
    expect(read).toEqual({ report: false, consumedToken: 'thread:key' })
    expect(
      evaluateThreadView({
        token: 'thread:key',
        consumedToken: read.consumedToken,
        unread: true,
        visible: true,
        focused: false,
      })
    ).toEqual({ report: false, consumedToken: 'thread:key' })
  })
})

describe('threadViewRequest', () => {
  it('carries the settled idle watermark when the thread has one', () => {
    expect(threadViewRequest(3)).toEqual({ idle: 3 })
  })

  it('clears only the manual mark without an idle time', () => {
    expect(threadViewRequest(undefined)).toEqual({})
  })
})
