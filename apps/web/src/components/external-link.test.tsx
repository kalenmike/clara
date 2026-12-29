import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ExternalLink } from '@/components/external-link'

vi.mock('@clara/ui/components/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: ({ children }: { children: ReactNode }) => (
    <span data-slot="tooltip-content">{children}</span>
  ),
}))

describe('ExternalLink', () => {
  it('renders a new-tab anchor with the full URL in the custom tooltip', () => {
    const href = 'https://example.com/a/very/long/path?q=1'
    const html = renderToStaticMarkup(
      <ExternalLink href={href} className="underline">
        Example
      </ExternalLink>
    )

    expect(html).toContain(`href="${href}"`)
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noreferrer"')
    expect(html).toContain('data-slot="typography-link"')
    expect(html).toContain('underline')
    expect(html).toContain('data-slot="tooltip-content"')
    expect(html).toContain(`>${href}<`)
  })

  it('renders a plain anchor without a tooltip when href is missing', () => {
    const html = renderToStaticMarkup(<ExternalLink className="underline">Label</ExternalLink>)

    expect(html).toContain('data-slot="typography-link"')
    expect(html).toContain('underline')
    expect(html).toContain('>Label</a>')
    expect(html).not.toContain('tooltip-content')
  })
})
