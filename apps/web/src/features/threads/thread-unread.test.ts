import { describe, expect, it } from 'vitest'
import { isThreadUnread } from './thread-unread'

describe('isThreadUnread', () => {
  it('treats a completed turn without a viewed marker as unread', () => {
    expect(isThreadUnread({ time: { created: 1, updated: 2, idle: 2 } })).toBe(true)
  })

  it('treats a newer idle transition as unread', () => {
    expect(isThreadUnread({ time: { created: 1, updated: 3, idle: 3, viewed: 2 } })).toBe(true)
  })

  it('treats the current idle transition as read', () => {
    expect(isThreadUnread({ time: { created: 1, updated: 2, idle: 2, viewed: 2 } })).toBe(false)
  })

  it('treats a thread without an idle transition as read', () => {
    expect(isThreadUnread({ time: { created: 1, updated: 1 } })).toBe(false)
  })

  it('treats a manual unread marker as unread even after a view', () => {
    expect(
      isThreadUnread({ time: { created: 1, updated: 2, idle: 2, viewed: 2, unread: 3 } })
    ).toBe(true)
  })
})
