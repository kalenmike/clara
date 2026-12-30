import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ArchiveIcon } from '@phosphor-icons/react'
import {
  SidebarThreadSwipe,
  type SidebarThreadSwipeProps,
} from '@/components/layout/sidebar-thread-swipe'

function render(overrides: Partial<SidebarThreadSwipeProps> = {}) {
  return renderToStaticMarkup(
    <SidebarThreadSwipe
      open={false}
      onOpenChange={vi.fn()}
      actionLabel="Archive thread"
      actionIcon={<ArchiveIcon />}
      onAction={vi.fn()}
      {...overrides}
    >
      <a href="/s/space-1/t/thread-1">Thread row</a>
    </SidebarThreadSwipe>
  )
}

function buttonTag(html: string) {
  const match = html.match(/<button[^>]*>/)
  if (!match) throw new Error('Expected an action button')
  return match[0]
}

describe('SidebarThreadSwipe', () => {
  it('renders the action as a sibling after the row and not inside its link', () => {
    const html = render()

    expect(html).toContain('</a>')
    expect(html.indexOf('</a>')).toBeLessThan(html.indexOf('<button'))
    expect(html).toContain('<a href="/s/space-1/t/thread-1">Thread row</a>')
    expect(html.indexOf('<button')).toBeGreaterThan(html.indexOf('</a>'))
  })

  it('keeps the action out of the tab order and accessibility tree while hidden', () => {
    const tag = buttonTag(render())

    expect(tag).toContain('aria-label="Archive thread"')
    expect(tag).toContain('aria-hidden="true"')
    expect(tag).toContain('tabindex="-1"')
    expect(tag).not.toContain('disabled=""')
  })

  it('exposes a focusable action once the row is open', () => {
    const html = render({ open: true })
    const tag = buttonTag(html)

    expect(tag).toContain('aria-label="Archive thread"')
    expect(tag).not.toContain('aria-hidden')
    expect(tag).toContain('tabindex="0"')
    expect(html).toContain('translate3d(-4.5rem, 0, 0)')
    expect(html).toContain('Archive thread</span>')
  })

  it('disables the action and shows a spinner while pending', () => {
    const html = render({ open: true, actionPending: true })
    const tag = buttonTag(html)

    expect(tag).toContain('disabled=""')
    expect(tag).toContain('aria-busy="true"')
    expect(html).toContain('animate-spin')
  })

  it('disables the action without a spinner when disabled', () => {
    const html = render({ open: true, actionDisabled: true })
    const tag = buttonTag(html)

    expect(tag).toContain('disabled=""')
    expect(tag).not.toContain('aria-busy')
    expect(html).not.toContain('animate-spin')
  })

  it('leaves vertical panning and pinch-zoom available and honors reduced motion', () => {
    const html = render()

    expect(html).toContain('touch-action:pan-y pinch-zoom')
    expect(html).toContain('motion-reduce:transition-none')
  })
})
