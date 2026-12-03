import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HarnessIcon } from '@/components/harness/harness-icon'

describe('HarnessIcon', () => {
  it('renders the asset for each shipped harness', () => {
    const opencode = renderToStaticMarkup(<HarnessIcon kind="opencode" />)

    expect(opencode).toContain('src="/assets/opencode-light.svg"')
    expect(opencode).toContain('src="/assets/opencode-dark.svg"')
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
