import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { EmptyThreadView } from '@/components/chat/empty-thread-view'

describe('EmptyThreadView', () => {
  it('renders a secondary action beside the primary action', () => {
    const html = renderToStaticMarkup(
      <EmptyThreadView
        title="What's next?"
        description="Start work"
        actionLabel="New brief"
        onAction={() => {}}
        secondaryAction={
          <a href="/settings/projects/p1" aria-label="Project settings">
            gear
          </a>
        }
      />
    )

    expect(html).toContain('New brief')
    expect(html).toContain('href="/settings/projects/p1"')
    expect(html).toContain('aria-label="Project settings"')
  })

  it('omits the action row when there are no actions', () => {
    const html = renderToStaticMarkup(<EmptyThreadView title="Nothing" description="No action" />)

    expect(html).not.toContain('New brief')
  })

  it('paints a background behind the content and pins a corner control', () => {
    const html = renderToStaticMarkup(
      <EmptyThreadView
        title="What's next?"
        description="Start work"
        background={<div data-testid="rain">rain</div>}
        corner={<button type="button">toggle</button>}
      />
    )

    expect(html.indexOf('data-testid="rain"')).toBeGreaterThan(-1)
    expect(html.indexOf('data-testid="rain"')).toBeLessThan(html.indexOf('Start work'))
    expect(html).toContain('toggle')
    expect(html).toContain('pb-20')
  })
})
