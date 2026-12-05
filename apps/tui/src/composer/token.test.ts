import { describe, expect, it } from 'vitest'
import { findToken, replaceToken } from './token.ts'

describe('findToken commands', () => {
  it('finds a command in the first word', () => {
    expect(findToken('/spaces', 3)).toEqual({
      kind: 'command',
      start: 0,
      end: 7,
      query: 'sp',
    })
  })

  it('finds a command when the cursor is at its end', () => {
    expect(findToken('/spaces', 7)).toEqual({
      kind: 'command',
      start: 0,
      end: 7,
      query: 'spaces',
    })
  })

  it('finds an empty query right after the slash', () => {
    expect(findToken('/', 1)).toEqual({ kind: 'command', start: 0, end: 1, query: '' })
  })

  it('ignores a command once the cursor leaves the first word', () => {
    expect(findToken('/spaces now', 8)).toBeNull()
    expect(findToken('/spaces now', 9)).toBeNull()
    expect(findToken('/spaces ', 8)).toBeNull()
  })

  it('ignores a slash that does not start the input', () => {
    expect(findToken(' /spaces', 3)).toBeNull()
    expect(findToken('hi /spaces', 5)).toBeNull()
  })

  it('ignores the character before the slash', () => {
    expect(findToken('/spaces', 0)).toBeNull()
  })
})

describe('findToken mentions', () => {
  it('finds a mention at the start of the input', () => {
    expect(findToken('@src', 4)).toEqual({
      kind: 'mention',
      start: 0,
      end: 4,
      query: 'src',
    })
    expect(findToken('@a', 1)).toEqual({ kind: 'mention', start: 0, end: 2, query: '' })
  })

  it('finds a mention after whitespace', () => {
    expect(findToken('hi @src/main.ts', 7)).toEqual({
      kind: 'mention',
      start: 3,
      end: 15,
      query: 'src',
    })
  })

  it('ignores a mention cursor before the marker', () => {
    expect(findToken('@src', 0)).toBeNull()
  })

  it('ignores an at sign inside a word', () => {
    expect(findToken('user@example.com', 6)).toBeNull()
    expect(findToken('hi x@y', 5)).toBeNull()
  })

  it('ignores a mention once the cursor leaves the token', () => {
    expect(findToken('hi @src ', 8)).toBeNull()
  })

  it('still finds a mention inside command arguments', () => {
    expect(findToken('/build @src', 9)).toEqual({
      kind: 'mention',
      start: 7,
      end: 11,
      query: 's',
    })
  })
})

describe('replaceToken', () => {
  it('replaces the token and adds a trailing space', () => {
    const token = findToken('/sp', 3)!
    expect(replaceToken('/sp', token, '/spaces ')).toEqual({
      text: '/spaces ',
      cursor: 8,
    })
  })

  it('adds the space when the value does not have one', () => {
    const token = findToken('@sr', 3)!
    expect(replaceToken('@sr', token, '@src')).toEqual({ text: '@src ', cursor: 5 })
  })

  it('does not add a second space when text follows the token', () => {
    const token = findToken('hi @sr there', 6)!
    expect(replaceToken('hi @sr there', token, '@src')).toEqual({
      text: 'hi @src there',
      cursor: 7,
    })
  })

  it('keeps the rest of the input', () => {
    const token = findToken('/sp', 3)!
    expect(replaceToken('/sp and more', token, '/spaces ')).toEqual({
      text: '/spaces  and more',
      cursor: 8,
    })
  })
})
