import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ThreadCaseLink } from '@/components/chat/thread-case-link'

function render(caseID: string) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <ThreadCaseLink caseID={caseID} />
    </MemoryRouter>
  )
}

describe('ThreadCaseLink', () => {
  it('links the thread title to its Case', () => {
    const html = render('case-1')

    expect(html).toContain('href="/activity/cases/case-1"')
    expect(html).toContain('aria-label="Open case"')
  })

  it('escapes a Case ID that needs URL encoding', () => {
    expect(render('case/1')).toContain('href="/activity/cases/case%2F1"')
  })
})
