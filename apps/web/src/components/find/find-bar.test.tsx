import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { FindBar } from '@/components/find/find-bar'

function render(overrides: Partial<Parameters<typeof FindBar>[0]> = {}) {
  return renderToStaticMarkup(
    <FindBar
      label="Find in file"
      query="needle"
      onQueryChange={vi.fn()}
      matchCount={2}
      statusText="1 of 2"
      focusRequest={0}
      onPrevious={vi.fn()}
      onNext={vi.fn()}
      onClose={vi.fn()}
      {...overrides}
    />
  )
}

describe('FindBar', () => {
  it('names the surface in its search form, input, and placeholder', () => {
    const html = render()
    expect(html).toContain('aria-label="Find in file"')
    expect(html).toContain('placeholder="Find in file"')
    expect(html).toContain('1 of 2')
  })

  it('shows a spinner while busy and only offers Retry when given', () => {
    const busy = render({ busy: true, statusText: 'Searching…' })
    expect(busy).toContain('aria-busy="true"')
    expect(busy).not.toContain('Retry')

    const failed = render({ statusText: 'Could not search', onRetry: vi.fn() })
    expect(failed).toContain('Retry')
  })

  it('stays at the top by default and moves only the wide overlay to the bottom', () => {
    expect(render()).toContain('md:top-2')

    const bottom = render({ placement: 'bottom' })
    expect(bottom).toContain('md:bottom-2')
    expect(bottom).not.toContain('md:top-2')
  })

  it('hides the status line when there is no text to show', () => {
    expect(render({ query: '', statusText: '' })).not.toContain('role="status"')
  })
})
