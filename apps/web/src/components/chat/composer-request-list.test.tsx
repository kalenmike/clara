import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraForm } from '@clara/api-contract'
import { ComposerRequestList } from '@/components/chat/composer-request-list'

const form: ClaraForm = {
  id: 'form-1',
  threadID: 'thread-1',
  title: 'Which branch should I use?',
  fields: [{ key: 'branch', type: 'string', title: 'Branch' }],
}

function render(selected = true) {
  return renderToStaticMarkup(
    <ComposerRequestList
      forms={[form]}
      selection={selected ? { kind: 'form', formID: form.id } : 'none'}
      answers={{}}
      touchedForms={{}}
      pending={false}
      onSelectionChange={vi.fn()}
      onAnswersChange={vi.fn()}
    />
  )
}

describe('ComposerRequestList', () => {
  it('keeps the question band full width and centres the cards in the thread column', () => {
    const html = render()

    expect(html).toContain('shrink-0 border-b bg-muted/20 px-2')
    expect(html).toContain('mx-auto w-full max-w-3xl')
    expect(html.indexOf('mx-auto w-full max-w-3xl')).toBeLessThan(
      html.indexOf('Which branch should I use?')
    )
    expect(html).toContain('Branch')
  })

  it('renders nothing without questions', () => {
    const html = renderToStaticMarkup(
      <ComposerRequestList
        forms={[]}
        selection="none"
        answers={{}}
        touchedForms={{}}
        pending={false}
        onSelectionChange={vi.fn()}
        onAnswersChange={vi.fn()}
      />
    )

    expect(html).toBe('')
  })
})
