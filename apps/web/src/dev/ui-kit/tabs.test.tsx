import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { Tooltip, TooltipProvider, TooltipTrigger } from '@clara/ui/components/tooltip'

function sample(orientation: 'horizontal' | 'vertical' = 'horizontal') {
  return renderToStaticMarkup(
    <Tabs defaultValue="overview" orientation={orientation}>
      <TabsList aria-label="Sample views">
        <TabsTrigger value="overview" icon={<span data-icon="overview" />}>
          Overview
        </TabsTrigger>
        <TabsTrigger value="settings" icon={<span data-icon="settings" />} aria-label="Settings" />
        <TabsTrigger value="history">History</TabsTrigger>
      </TabsList>
      <TabsContent value="overview">Overview content</TabsContent>
    </Tabs>
  )
}

describe('Tabs', () => {
  it('supports icon with text, icon only, and text only items', () => {
    const html = sample()

    expect(html.match(/data-slot="tabs-icon"/g)).toHaveLength(2)
    expect(html).toContain('Overview')
    expect(html).toContain('aria-label="Settings"')
    expect(html).not.toContain('>Settings<')
    expect(html).toContain('History')
  })

  it('separates items and marks the active tab through aria-selected', () => {
    const html = sample()

    expect(html.match(/data-slot="tabs-separator"/g)).toHaveLength(2)
    expect(html).toMatch(/aria-selected="true"[^>]*aria-controls="[^"]*-content-overview"/)
    expect(html).toContain('aria-selected:bg-primary/10')
    expect(html).toContain('aria-selected:text-primary')
  })

  it('pads horizontal tabs, keeps the theme control radius, and omits vertical separators', () => {
    const horizontal = sample()
    const vertical = sample('vertical')

    expect(horizontal).toContain('data-[orientation=horizontal]:p-1')
    expect(horizontal).toContain('data-[orientation=horizontal]:h-10')
    expect(horizontal).toContain('data-[orientation=horizontal]:bg-muted')
    expect(horizontal).toContain('data-[orientation=horizontal]:rounded-control')
    expect(horizontal).toContain('flex-none')
    expect(horizontal).toContain('px-3')
    expect(horizontal).toContain('py-1.5')
    expect(horizontal).toContain('rounded-control')
    expect(horizontal).not.toMatch(/rounded-(?:none|full)\b/)
    expect(vertical).not.toContain('data-slot="tabs-separator"')
  })

  it('keeps trigger slots and selected state when a tooltip wraps the trigger', () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <Tabs defaultValue="info">
          <TabsList aria-label="Panel tabs">
            <Tooltip>
              <TooltipTrigger asChild>
                <TabsTrigger value="info" icon={<span data-icon="info" />} aria-label="Info" />
              </TooltipTrigger>
            </Tooltip>
          </TabsList>
        </Tabs>
      </TooltipProvider>
    )

    expect(html).toContain('data-slot="tabs-trigger"')
    expect(html).not.toContain('data-slot="tooltip-trigger"')
    expect(html).toMatch(/aria-selected="true"[^>]*aria-label="Info"/)
  })
})
