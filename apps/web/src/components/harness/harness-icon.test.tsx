import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HarnessIcon } from '@/components/harness/harness-icon'

describe('HarnessIcon', () => {
  it('renders the asset for each shipped harness', () => {
    expect(renderToStaticMarkup(<HarnessIcon kind="opencode" />)).toContain(
      'src="/assets/opencode.svg"'
    )
    expect(renderToStaticMarkup(<HarnessIcon kind="claude" />)).toContain(
      'src="/assets/claude-code.svg"'
    )
    expect(renderToStaticMarkup(<HarnessIcon kind="pi" />)).toContain('src="/assets/pi.svg"')
  })

  it('falls back to the CPU mark for an unknown harness', () => {
    const markup = renderToStaticMarkup(<HarnessIcon kind="custom" />)

    expect(markup).not.toContain('<img')
    expect(markup).toContain('svg')
  })
})
