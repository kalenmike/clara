import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { MatrixRainToggle } from '@/components/start/matrix-rain-toggle'

function render(enabled: boolean): string {
  return renderToStaticMarkup(
    <TooltipProvider>
      <MatrixRainToggle enabled={enabled} onEnabledChange={() => {}} />
    </TooltipProvider>
  )
}

describe('MatrixRainToggle', () => {
  it('is a single labelled button that reports its state', () => {
    expect(render(true)).toContain('aria-label="Background animation"')
    expect(render(true)).toContain('aria-pressed="true"')
    expect(render(false)).toContain('aria-pressed="false"')
  })

  it('draws the slash only while the animation is off', () => {
    expect(render(true)).not.toContain('M48 40 208 216')
    expect(render(false)).toContain('M48 40 208 216')
  })
})
