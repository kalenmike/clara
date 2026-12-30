import { describe, expect, it } from 'vitest'
import { HOLD_MS, IDLE_PRESS, pressGesture, type PressEvent } from './press-gesture'

function run(events: PressEvent[]) {
  let state = IDLE_PRESS
  const actions = events.map((event) => {
    const result = pressGesture(state, event)
    state = result.state
    return result.action
  })
  return { state: state.kind, actions }
}

describe('pressGesture', () => {
  it('stops when a hold is released', () => {
    expect(
      run([
        { type: 'press', at: 0 },
        { type: 'release', at: HOLD_MS, listening: true },
      ])
    ).toEqual({ state: 'idle', actions: ['start', 'stop-hold'] })
  })

  it('keeps listening after a tap until the next press', () => {
    expect(
      run([
        { type: 'press', at: 0 },
        { type: 'release', at: HOLD_MS - 1, listening: false },
        { type: 'press', at: 5_000 },
        { type: 'release', at: 5_050, listening: true },
      ])
    ).toEqual({ state: 'idle', actions: ['start', undefined, 'stop', undefined] })
  })

  it('cancels a hold released before listening began', () => {
    expect(
      run([
        { type: 'press', at: 0 },
        { type: 'release', at: 2_000, listening: false },
      ])
    ).toEqual({ state: 'idle', actions: ['start', 'cancel'] })
  })

  it('never latches when the system takes the pointer away', () => {
    expect(
      run([
        { type: 'press', at: 0 },
        { type: 'interrupt', at: 50, listening: false },
      ])
    ).toEqual({ state: 'idle', actions: ['start', 'cancel'] })
  })

  it('toggles from the keyboard', () => {
    expect(run([{ type: 'toggle' }, { type: 'toggle' }])).toEqual({
      state: 'idle',
      actions: ['start', 'stop'],
    })
  })

  it('ignores the release after listening ended by itself', () => {
    expect(
      run([
        { type: 'press', at: 0 },
        { type: 'ended' },
        { type: 'release', at: 9_000, listening: false },
      ])
    ).toEqual({ state: 'idle', actions: ['start', undefined, undefined] })
  })
})
