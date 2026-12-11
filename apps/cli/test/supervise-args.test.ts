import { describe, expect, it } from 'vitest'
import { START_ORDER } from '../src/service/specs.ts'
import { superviseServices } from '../src/supervisor/args.ts'

describe('superviseServices', () => {
  it('starts the default stack when a login service names no targets', () => {
    expect(superviseServices([])).toEqual([...START_ORDER])
  })

  it('honours explicit targets in either form', () => {
    expect(superviseServices(['--services=hub,engine'])).toEqual(['hub', 'engine'])
    expect(superviseServices(['hub', 'engine'])).toEqual(['hub', 'engine'])
    expect(superviseServices(['--services', 'hub'])).toEqual(['hub'])
  })

  it('keeps an explicit empty or unknown selection empty', () => {
    expect(superviseServices(['--services='])).toEqual([])
    expect(superviseServices(['--services'])).toEqual([])
    expect(superviseServices(['bogus'])).toEqual([])
  })

  it('ignores unrelated flags', () => {
    expect(superviseServices(['--no-color', 'lab'])).toEqual(['lab'])
  })
})
