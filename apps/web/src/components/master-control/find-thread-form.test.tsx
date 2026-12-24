import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ClaraApiError } from '@clara/sdk'
import { FindThreadForm } from './find-thread-form'

function render(input: { value?: string; pending?: boolean; error?: unknown }) {
  return renderToStaticMarkup(
    <FindThreadForm
      value={input.value ?? ''}
      pending={input.pending ?? false}
      error={input.error ?? null}
      onChange={vi.fn()}
      onSubmit={vi.fn()}
      onBack={vi.fn()}
    />
  )
}

describe('FindThreadForm', () => {
  it('blocks submit while empty or pending', () => {
    expect(render({})).toContain('disabled=""')
    expect(render({ value: 'id' })).not.toContain('disabled=""')
    expect(render({ value: 'id', pending: true })).toContain('disabled=""')
  })

  it('keeps the text beside an inline error', () => {
    const html = render({ value: 'nope', error: new ClaraApiError(404, 'thread_unknown', 'raw') })
    expect(html).toContain('value="nope"')
    expect(html).toContain('role="alert"')
    expect(html).toContain('No thread with that ID')
  })
})
