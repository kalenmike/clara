import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SidebarThreadSearch } from '@/components/layout/sidebar-thread-search'
import { threadSearchRevealReducer } from '@/features/threads/use-thread-search-reveal'

describe('sidebar thread search state', () => {
  it('opens when the resting icon is activated', () => {
    expect(threadSearchRevealReducer(false, { type: 'activate' })).toBe(true)
  })

  it('stays open while editing, including after the text is deleted', () => {
    expect(threadSearchRevealReducer(true, { type: 'edit' })).toBe(true)
  })

  it('keeps the field open while an empty query still has focus', () => {
    expect(
      threadSearchRevealReducer(true, { type: 'blur', valueLength: 0, focusInside: true })
    ).toBe(true)
  })

  it('collapses an empty query when focus leaves', () => {
    expect(
      threadSearchRevealReducer(true, { type: 'blur', valueLength: 0, focusInside: false })
    ).toBe(false)
  })

  it('keeps an active query open when focus leaves', () => {
    expect(
      threadSearchRevealReducer(true, { type: 'blur', valueLength: 3, focusInside: false })
    ).toBe(true)
  })

  it('collapses an empty query on an outside pointer press', () => {
    expect(threadSearchRevealReducer(true, { type: 'outside-pointer', valueLength: 0 })).toBe(false)
  })

  it('keeps an active query open on an outside pointer press', () => {
    expect(threadSearchRevealReducer(true, { type: 'outside-pointer', valueLength: 3 })).toBe(true)
  })

  it('closes on an explicit collapse action', () => {
    expect(threadSearchRevealReducer(true, { type: 'collapse' })).toBe(false)
  })
})

describe('SidebarThreadSearch', () => {
  it('rests as a right-aligned icon with the field inert and clipped', () => {
    const html = renderToStaticMarkup(
      <SidebarThreadSearch value="" pending={false} onChange={() => undefined} />
    )

    expect(html).toContain('aria-label="Search threads"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('translate-x-[calc(100%-2.75rem)]')
    expect(html).toContain('md:translate-x-[calc(100%-2rem)]')
    expect(html).toContain('motion-reduce:transition-none')
    expect(html).toContain('opacity-0')
    expect(html).toContain('inert=""')
    expect(html).toContain('aria-hidden="true"')
    expect(html).not.toContain('Clear search')
  })
})
