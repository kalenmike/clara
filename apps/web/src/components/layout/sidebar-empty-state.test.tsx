import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SidebarSectionEmptyState } from '@/components/layout/sidebar-empty-state'

describe('SidebarSectionEmptyState', () => {
  it('shows a muted dotted tray for an empty Inbox', () => {
    const html = renderToStaticMarkup(<SidebarSectionEmptyState section="inbox" />)

    expect(html).toContain('stroke-dasharray="1.5 3"')
    expect(html).toContain('sr-only">Nothing to review')
  })

  it('renders nothing for an empty Outbox', () => {
    expect(renderToStaticMarkup(<SidebarSectionEmptyState section="outbox" />)).toBe('')
  })
})
