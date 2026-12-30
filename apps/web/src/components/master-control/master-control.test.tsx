import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MasterControlButton } from '@/components/master-control/master-control'

vi.mock('@/components/master-control/master-control-dialog', () => ({
  MasterControlDialog: () => null,
}))

vi.mock('@clara/ui/components/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: () => null,
}))

describe('MasterControlButton', () => {
  it('renders a sidebar-sized dialog trigger with the shortcut hint', () => {
    const html = renderToStaticMarkup(<MasterControlButton />)

    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-keyshortcuts="Control+P Meta+P"')
    expect(html).toContain('Open Master Control')
    expect(html).toContain('h-11 w-auto min-w-11 flex-1')
    expect(html).toContain('md:h-8 md:min-w-0')
  })
})
