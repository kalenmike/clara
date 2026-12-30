import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { GitCommitRow } from '@/components/layout/git-commit-row'

const COMMIT = {
  hash: 'abcdef1234567890',
  authorName: 'Dev',
  authorEmail: 'dev@example.com',
  authoredAt: '2026-01-01T00:00:00Z',
  subject: 'feat(web): add disclosure marker',
  body: '',
}

describe('GitCommitRow', () => {
  it('marks its collapsible header as a navigation item and disclosure', () => {
    const html = renderToStaticMarkup(<GitCommitRow commit={COMMIT} />)
    const trigger = html.match(/<button[^>]*aria-expanded="false"[^>]*>/)?.[0] ?? ''

    expect(trigger).toContain('data-navigation-disclosure=""')
    expect(trigger).toContain('data-navigation-item=""')
    expect(html.match(/data-navigation-disclosure=""/g)).toHaveLength(1)
  })
})
