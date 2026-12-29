import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PANEL_UNAVAILABLE_MESSAGE } from '../lib/panel-errors.ts'
import { PanelUnavailable } from './panel-unavailable.tsx'

describe('PanelUnavailable', () => {
  it('explains that the hub panel is turned off instead of prompting for credentials', () => {
    const html = renderToStaticMarkup(<PanelUnavailable onRetry={() => undefined} />)

    expect(html).toContain(PANEL_UNAVAILABLE_MESSAGE)
    expect(html).toMatch(/<h1[^>]*data-variant="body"/)
    expect(html).toContain('Start or enable the panel service')
    expect(html).toContain('Try again')
    expect(html).not.toContain('Sign in to the hub panel')
    expect(html).not.toContain('Password')
  })
})
