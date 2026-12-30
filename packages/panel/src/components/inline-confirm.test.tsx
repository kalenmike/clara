import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { InlineConfirm } from './inline-confirm.tsx'

function render(pending: boolean) {
  return renderToStaticMarkup(
    <InlineConfirm
      title="Regenerate relay room?"
      description="Every paired device must pair again."
      confirmLabel="Regenerate room"
      pendingLabel="Regenerating…"
      pending={pending}
      onCancel={() => undefined}
      onConfirm={() => undefined}
    />
  )
}

describe('InlineConfirm', () => {
  it('announces the consequence beside Cancel and the action', () => {
    const html = render(false)
    expect(html).toContain('role="alert"')
    expect(html).toContain('Every paired device must pair again.')
    expect(html).toContain('Cancel')
    expect(html).toContain('Regenerate room')
  })

  it('blocks both actions while pending', () => {
    const html = render(true)
    expect(html).toContain('Regenerating…')
    expect(html.match(/<button[^>]*disabled=""/g)).toHaveLength(2)
  })
})
