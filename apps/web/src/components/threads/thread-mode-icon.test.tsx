import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ThreadModeIcon } from './thread-mode-icon'

describe('ThreadModeIcon', () => {
  it('mutes the read-only Plan icon', () => {
    const html = renderToStaticMarkup(<ThreadModeIcon kind="plan" />)

    expect(html).toContain('text-muted-foreground')
    expect(html).not.toContain('text-primary/80')
  })

  it('highlights Act and custom modes with the theme color', () => {
    expect(renderToStaticMarkup(<ThreadModeIcon kind="act" />)).toContain('text-primary/80')
    expect(renderToStaticMarkup(<ThreadModeIcon kind="custom" />)).toContain('text-primary/80')
  })
})
