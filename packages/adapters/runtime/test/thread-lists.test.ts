import { mkdtempSync, realpathSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AdapterError } from '../src/errors.ts'
import {
  canonicalDirectory,
  cursorOffset,
  existingDirectory,
  pageLimit,
  parseModelRef,
} from '../src/thread-lists.ts'

describe('directory helpers', () => {
  it('resolves a link and keeps a missing path as given', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'clara-thread-lists-')))
    const link = join(root, 'link')
    symlinkSync(root, link)
    expect(canonicalDirectory(link)).toBe(root)
    expect(canonicalDirectory('/nonexistent/clara')).toBe('/nonexistent/clara')
    expect(existingDirectory(link)).toBe(root)
  })

  it('rejects a missing directory that must exist', () => {
    try {
      existingDirectory('/nonexistent/clara')
      expect.unreachable()
    } catch (cause) {
      expect(cause).toBeInstanceOf(AdapterError)
      expect((cause as AdapterError).status).toBe(404)
      expect((cause as AdapterError).code).toBe('LocationNotFoundError')
    }
  })
})

describe('paging helpers', () => {
  it('holds a page size between 1 and the largest page', () => {
    expect(pageLimit(undefined)).toBe(100)
    expect(pageLimit(0)).toBe(1)
    expect(pageLimit(7.9)).toBe(7)
    expect(pageLimit(500)).toBe(100)
    expect(pageLimit(500, 250)).toBe(250)
  })

  it('reads an offset cursor and ignores anything else', () => {
    expect(cursorOffset('offset:40')).toBe(40)
    expect(cursorOffset('12')).toBe(12)
    for (const cursor of [undefined, '', 'offset:', 'offset:-1', 'offset:1.5', 'abc']) {
      expect(cursorOffset(cursor), String(cursor)).toBe(0)
    }
  })
})

describe('parseModelRef', () => {
  it('keeps the known fields of a complete reference', () => {
    expect(parseModelRef({ id: 'm', providerID: 'p', variant: 'high', extra: 1 })).toEqual({
      id: 'm',
      providerID: 'p',
      variant: 'high',
    })
    expect(parseModelRef({ id: 'm', providerID: 'p', variant: 3 })).toEqual({
      id: 'm',
      providerID: 'p',
    })
  })

  it('rejects anything incomplete', () => {
    for (const value of [undefined, null, 'm', ['m'], { id: 'm' }, { providerID: 'p' }]) {
      expect(parseModelRef(value)).toBeUndefined()
    }
  })
})
