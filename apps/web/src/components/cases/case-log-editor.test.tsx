import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CaseLogEditor } from '@/components/cases/case-log-editor'

describe('CaseLogEditor', () => {
  it('offers free-text category input with standard and existing category suggestions', () => {
    const html = renderToStaticMarkup(
      <CaseLogEditor
        initialCategory="Research"
        initialBody="Read the design doc."
        suggestions={['Summary', 'Update', 'Decision', 'Open question', 'Next step', 'Research']}
        submitLabel="Save entry"
        onSubmit={() => undefined}
      />
    )

    expect(html).toContain('value="Research"')
    expect(html).toContain('Read the design doc.')
    expect(html).toContain('<datalist')
    for (const suggestion of [
      'Summary',
      'Update',
      'Decision',
      'Open question',
      'Next step',
      'Research',
    ]) {
      expect(html).toContain(`value="${suggestion}"`)
    }
    expect(html).toContain('Save entry')
  })

  it('shows the error and disables empty submissions', () => {
    const html = renderToStaticMarkup(
      <CaseLogEditor
        suggestions={['Summary']}
        error="Could not save the entry"
        onSubmit={() => undefined}
      />
    )

    expect(html).toContain('Could not save the entry')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Add log entry/s)
  })
})
