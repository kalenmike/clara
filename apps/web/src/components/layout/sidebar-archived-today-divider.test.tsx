import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SidebarArchivedTodayDivider } from '@/components/layout/sidebar-archived-today-divider'

describe('SidebarArchivedTodayDivider', () => {
  it('draws a centered percentage-width rule hidden from assistive tech', () => {
    const html = renderToStaticMarkup(<SidebarArchivedTodayDivider />)

    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('w-1/4')
    expect(html).toContain('mx-auto')
    expect(html).toContain('border-t')
    expect(html).not.toContain('w-full')
  })
})
