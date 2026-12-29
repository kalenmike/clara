import { renderToStaticMarkup } from 'react-dom/server'
import { GitBranchIcon } from '@phosphor-icons/react'
import { describe, expect, it } from 'vitest'
import { Button } from '@clara/ui/components/button'
import { SidebarSection } from '@clara/ui/patterns/sidebar-section'

describe('SidebarSection', () => {
  it('renders the shared disclosure section with icon, metadata, and actions', () => {
    const html = renderToStaticMarkup(
      <SidebarSection
        title="Git"
        icon={<GitBranchIcon />}
        meta="3 changes"
        actions={
          <Button variant="ghost" size="icon-xs" aria-label="Refresh git">
            R
          </Button>
        }
        open
        onOpenChange={() => {}}
      >
        Section body
      </SidebarSection>
    )

    expect(html).toContain('data-slot="sidebar-section"')
    expect(html).toContain('data-variant="panel"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Git<')
    expect(html).toContain('3 changes')
    expect(html).toContain('aria-label="Refresh git"')
    expect(html).toContain('Section body')
  })

  it('supports the left sidebar variant and a plain div wrapper', () => {
    const html = renderToStaticMarkup(
      <SidebarSection
        as="div"
        variant="sidebar"
        title="Spaces"
        defaultOpen
        className="rounded-popover"
      >
        Sidebar body
      </SidebarSection>
    )

    expect(html).toContain('<div data-slot="sidebar-section"')
    expect(html).toContain('data-variant="sidebar"')
    expect(html).toContain('uppercase')
    expect(html).toContain('Sidebar body')
  })
})
