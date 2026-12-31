import { describe, expect, it } from 'vitest'
import { splitFrontmatter } from '@/features/files/frontmatter'

describe('splitFrontmatter', () => {
  it('parses a YAML mapping and keeps the body', () => {
    const result = splitFrontmatter(
      '---\ntitle: Release notes\ntags:\n  - release\n  - docs\npublished: true\n---\n# Release notes\n\nBody.\n'
    )

    expect(result).toEqual({
      data: { title: 'Release notes', tags: ['release', 'docs'], published: true },
      body: '# Release notes\n\nBody.\n',
    })
  })

  it('handles a BOM, CRLF line endings, and a dots closing delimiter', () => {
    const result = splitFrontmatter('\uFEFF---\r\ntitle: Notes\r\n...\r\nBody\r\n')

    expect(result).toEqual({ data: { title: 'Notes' }, body: 'Body\r\n' })
  })

  it('keeps blank lines after the closing delimiter', () => {
    const result = splitFrontmatter('---\ntitle: Notes\n---\n\nBody\n')

    expect(result).toEqual({ data: { title: 'Notes' }, body: '\nBody\n' })
  })

  it('returns an empty mapping for an empty block so the body still renders', () => {
    expect(splitFrontmatter('---\n---\nBody\n')).toEqual({ data: {}, body: 'Body\n' })
    expect(splitFrontmatter('---\n# just a comment\n---\nBody')).toEqual({
      data: {},
      body: 'Body',
    })
  })

  it('returns an empty body when the file is only front matter', () => {
    expect(splitFrontmatter('---\ntitle: Notes\n---')).toEqual({
      data: { title: 'Notes' },
      body: '',
    })
  })

  it('leaves files without a complete mapping untouched', () => {
    const cases = [
      '# Heading\n---\ntitle: Not front matter\n---\n',
      '---\ntitle: Unclosed\n',
      '---\ntitle: [broken\n---\nBody\n',
      '---\n- one\n- two\n---\nBody\n',
      '---\njust a string\n---\nBody\n',
      '  ---\ntitle: Indented\n---\nBody\n',
      '\n---\ntitle: After a blank line\n---\nBody\n',
    ]

    for (const source of cases) {
      expect(splitFrontmatter(source)).toBeUndefined()
    }
  })

  it('does not treat four hyphens as a delimiter', () => {
    expect(splitFrontmatter('----\ntitle: Notes\n---\nBody')).toBeUndefined()
    expect(splitFrontmatter('---\ntitle: Notes\n----\nBody')).toBeUndefined()
  })
})
