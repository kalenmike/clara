import { describe, expect, it } from 'vitest'
import { parseConventionalHeader, splitCommitBody } from './use-git'

describe('parseConventionalHeader', () => {
  it('splits type, scope, and description', () => {
    expect(parseConventionalHeader('fix(web): poll a shell job for its full timeout')).toEqual({
      type: 'fix',
      scope: 'web',
      breaking: false,
      description: 'poll a shell job for its full timeout',
    })
  })

  it('reads breaking markers with and without a scope', () => {
    expect(parseConventionalHeader('feat(api)!: drop the old route')).toMatchObject({
      type: 'feat',
      scope: 'api',
      breaking: true,
    })
    expect(parseConventionalHeader('feat!: drop the old route')).toMatchObject({
      type: 'feat',
      scope: undefined,
      breaking: true,
    })
  })

  it('lowercases the type and trims the description', () => {
    expect(parseConventionalHeader('  FEAT(web):   add a row  ')).toEqual({
      type: 'feat',
      scope: 'web',
      breaking: false,
      description: 'add a row',
    })
  })

  it('ignores subjects that are not conventional', () => {
    expect(parseConventionalHeader('Update the docs')).toBeUndefined()
    expect(parseConventionalHeader('fix - no colon')).toBeUndefined()
    expect(parseConventionalHeader('fix:')).toBeUndefined()
  })
})

describe('splitCommitBody', () => {
  it('pulls co-authors out and keeps the rest', () => {
    expect(
      splitCommitBody(
        [
          'Keep the change.',
          '',
          'Co-authored-by: Ada Lovelace <ada@example.com>',
          'Co-authored-by: Grace Hopper <grace@example.com>',
        ].join('\n')
      )
    ).toEqual({
      message: 'Keep the change.',
      coAuthors: [
        { name: 'Ada Lovelace', email: 'ada@example.com' },
        { name: 'Grace Hopper', email: 'grace@example.com' },
      ],
    })
  })

  it('falls back to the address when a trailer has no name', () => {
    expect(splitCommitBody('Co-authored-by: <ada@example.com>')).toEqual({
      message: '',
      coAuthors: [{ name: 'ada@example.com', email: 'ada@example.com' }],
    })
  })

  it('keeps other trailers and empty bodies', () => {
    expect(splitCommitBody('Signed-off-by: Ada <ada@example.com>')).toEqual({
      message: 'Signed-off-by: Ada <ada@example.com>',
      coAuthors: [],
    })
    expect(splitCommitBody('')).toEqual({ message: '', coAuthors: [] })
  })
})
