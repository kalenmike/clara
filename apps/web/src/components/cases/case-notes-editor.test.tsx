import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CaseNotesEditor } from '@/components/cases/case-notes-editor'

describe('CaseNotesEditor', () => {
  it('shows the saved notes and waits for a change before allowing save', () => {
    const html = renderToStaticMarkup(
      <CaseNotesEditor notes="Keep the design notes here." onSave={() => {}} />
    )

    expect(html).toContain('Keep the design notes here.')
    expect(html).toContain('Saved')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Save notes/s)
  })

  it('shows the save error while keeping the draft visible', () => {
    const html = renderToStaticMarkup(
      <CaseNotesEditor notes="Draft" error="Could not save notes" onSave={() => {}} />
    )

    expect(html).toContain('Draft')
    expect(html).toContain('Could not save notes')
  })
})
