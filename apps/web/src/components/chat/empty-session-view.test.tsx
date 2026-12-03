import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { EmptySessionView } from '@/components/chat/empty-session-view'

describe('EmptySessionView', () => {
  it('renders a secondary action beside the primary action', () => {
    const html = renderToStaticMarkup(
      <EmptySessionView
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
    const html = renderToStaticMarkup(<EmptySessionView title="Nothing" description="No action" />)

    expect(html).not.toContain('New brief')
  })
})
