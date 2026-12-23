import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { filterThreadsByTitle, searchThreadRows } from './thread-search'

function thread(id: string, title?: string): ClaraThread {
  return { id, title, time: { created: 1, updated: 1 } } as ClaraThread
}

const ids = (threads: readonly ClaraThread[]) => threads.map(({ id }) => id)

describe('filterThreadsByTitle', () => {
  const threads = [thread('relay', 'Fix Relay reconnect'), thread('docs', 'Docs'), thread('none')]

  it('ignores case and surrounding whitespace', () => {
    expect(ids(filterThreadsByTitle(threads, '  rELAY '))).toEqual(['relay'])
  })

  it('keeps every thread for blank text', () => {
    expect(filterThreadsByTitle(threads, '  ')).toBe(threads)
  })

  it('never matches an untitled thread', () => {
    expect(filterThreadsByTitle(threads, 'untitled')).toEqual([])
  })
})

describe('searchThreadRows', () => {
  const loaded = [thread('a', 'Relay one'), thread('b', 'Docs')]

  it('shows loaded matches before the server answers', () => {
    const rows = searchThreadRows({ loaded, server: [], search: 'relay', serverSettled: false })
    expect(ids(rows)).toEqual(['a'])
  })

  it('adds server matches once each, including ones that match beyond the title', () => {
    const server = [thread('a', 'Relay one'), thread('old', 'Relay two'), thread('body', 'Other')]
    const rows = searchThreadRows({ loaded, server, search: 'relay', serverSettled: true })
    expect(ids(rows)).toEqual(['a', 'old', 'body'])
  })

  it('holds rows from earlier text to the title match', () => {
    const server = [thread('old', 'Relay two'), thread('body', 'Other')]
    const rows = searchThreadRows({ loaded, server, search: 'relay t', serverSettled: false })
    expect(ids(rows)).toEqual(['old'])
  })
})
