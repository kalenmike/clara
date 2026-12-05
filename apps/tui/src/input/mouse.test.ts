import { describe, expect, it } from 'vitest'
import { createWheelParser, mouseEnabled, type WheelDirection } from './mouse.ts'

function collect(): { directions: WheelDirection[]; parse: (chunk: string) => void } {
  const directions: WheelDirection[] = []
  return { directions, parse: createWheelParser((direction) => directions.push(direction)) }
}

describe('createWheelParser', () => {
  it('reports wheel up and wheel down', () => {
    const { directions, parse } = collect()
    parse('\u001b[<64;10;20M')
    parse('\u001b[<65;10;20M')
    expect(directions).toEqual([1, -1])
  })

  it('ignores click and drag buttons', () => {
    const { directions, parse } = collect()
    parse('\u001b[<0;10;20M')
    parse('\u001b[<32;10;20M')
    parse('\u001b[<0;10;20m')
    expect(directions).toEqual([])
  })

  it('reads several wheel events from one chunk', () => {
    const { directions, parse } = collect()
    parse('\u001b[<64;10;20M\u001b[<64;10;20M\u001b[<65;10;20M')
    expect(directions).toEqual([1, 1, -1])
  })

  it('keeps a sequence split across chunks together', () => {
    const { directions, parse } = collect()
    parse('\u001b[<6')
    parse('4;10;20M')
    expect(directions).toEqual([1])
  })

  it('does not confuse ordinary input with an incomplete mouse report', () => {
    const { directions, parse } = collect()
    parse('hello')
    parse('\u001b[<65;1;1M world')
    expect(directions).toEqual([-1])
  })
})

describe('mouseEnabled', () => {
  it('is on by default and off only when explicitly disabled', () => {
    expect(mouseEnabled({})).toBe(true)
    expect(mouseEnabled({ CLARA_TUI_MOUSE: '1' })).toBe(true)
    expect(mouseEnabled({ CLARA_TUI_MOUSE: '0' })).toBe(false)
  })
})
