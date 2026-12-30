import { describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { createSidebarInfoCardStore } from '@/components/layout/sidebar-info-card-store'

const THREAD = { id: 'thread-1' } as ClaraThread
const OTHER = { id: 'thread-2' } as ClaraThread

function entry(thread: ClaraThread, anchor: HTMLElement) {
  return {
    threadID: thread.id,
    anchor,
    body: { thread, status: 'idle' as const },
  }
}

describe('sidebar info card store', () => {
  it('opens one card, notifies subscribers, and dismisses it', () => {
    const store = createSidebarInfoCardStore()
    const anchor = {} as HTMLElement
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)

    expect(store.getSnapshot()).toBeNull()
    expect(store.dismiss()).toBe(false)

    store.open(entry(THREAD, anchor))
    expect(store.getSnapshot()?.threadID).toBe('thread-1')
    expect(listener).toHaveBeenCalledTimes(1)

    expect(store.dismiss()).toBe(true)
    expect(store.getSnapshot()).toBeNull()
    expect(store.dismiss()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    store.open(entry(THREAD, anchor))
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('keeps only the latest card when another row is revealed', () => {
    const store = createSidebarInfoCardStore()
    const firstAnchor = {} as HTMLElement
    const secondAnchor = {} as HTMLElement

    store.open(entry(THREAD, firstAnchor))
    store.open(entry(OTHER, secondAnchor))

    expect(store.getSnapshot()).toEqual(entry(OTHER, secondAnchor))
    expect(store.dismiss()).toBe(true)
    expect(store.getSnapshot()).toBeNull()
  })
})
