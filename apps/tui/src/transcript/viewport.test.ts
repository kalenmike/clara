import { describe, expect, it } from 'vitest'
import { windowLines, windowRange } from './viewport.ts'

const lines = ['one', 'two', 'three', 'four']

describe('windowLines', () => {
  it('returns the newest tail at offset zero', () => {
    expect(windowLines(lines, 2, 0)).toEqual({
      lines: ['three', 'four'],
      maxOffset: 2,
    })
  })

  it('moves up through older lines for a positive offset', () => {
    expect(windowLines(lines, 2, 1)).toEqual({
      lines: ['two', 'three'],
      maxOffset: 2,
    })
  })

  it('clamps an offset that would run past the start', () => {
    expect(windowLines(lines, 2, 99)).toEqual({
      lines: ['one', 'two'],
      maxOffset: 2,
    })
  })

  it('clamps a negative offset to the newest tail', () => {
    expect(windowLines(lines, 2, -5)).toEqual({
      lines: ['three', 'four'],
      maxOffset: 2,
    })
  })

  it('treats a non-finite offset as zero', () => {
    expect(windowLines(lines, 2, Number.NaN).lines).toEqual(['three', 'four'])
  })

  it('shows every line when the window is larger than the list', () => {
    expect(windowLines(lines, 10, 0)).toEqual({
      lines,
      maxOffset: 0,
    })
  })

  it('returns nothing for a zero or negative window', () => {
    expect(windowLines(lines, 0, 0)).toEqual({ lines: [], maxOffset: 0 })
    expect(windowLines(lines, -3, 0)).toEqual({ lines: [], maxOffset: 0 })
  })

  it('handles an empty list', () => {
    expect(windowLines([], 4, 0)).toEqual({ lines: [], maxOffset: 0 })
  })
})

describe('windowRange', () => {
  it('reports a range that never exceeds the list', () => {
    expect(windowRange(10, 3, 99)).toEqual({ start: 0, end: 3, maxOffset: 7 })
  })

  it('advances the range exactly one line per offset', () => {
    expect(windowRange(10, 3, 1)).toEqual({ start: 6, end: 9, maxOffset: 7 })
  })

  it('handles a fractional window size', () => {
    expect(windowRange(5, 2.9, 0)).toEqual({ start: 3, end: 5, maxOffset: 3 })
  })
})
