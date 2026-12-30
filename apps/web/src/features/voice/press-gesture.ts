/** A press at least this long is a hold; anything shorter is a tap. */
export const HOLD_MS = 300

export type PressState =
  { kind: 'idle' } | { kind: 'pressing'; since: number } | { kind: 'latched' }

export type PressEvent =
  | { type: 'press'; at: number }
  | { type: 'release'; at: number; listening: boolean }
  /** The system took the pointer away, for example for a permission prompt. */
  | { type: 'interrupt'; at: number; listening: boolean }
  /** A keyboard or assistive-technology click, which has no hold. */
  | { type: 'toggle' }
  /** Listening ended without the button. */
  | { type: 'ended' }

export type PressAction = 'start' | 'stop' | 'stop-hold' | 'cancel' | undefined

export const IDLE_PRESS: PressState = { kind: 'idle' }

/** Decide what holding, tapping, or toggling the microphone button does. */
export function pressGesture(
  state: PressState,
  event: PressEvent
): { state: PressState; action: PressAction } {
  switch (event.type) {
    case 'press':
      if (state.kind === 'idle') {
        return { state: { kind: 'pressing', since: event.at }, action: 'start' }
      }
      if (state.kind === 'latched') return { state: IDLE_PRESS, action: 'stop' }
      return { state, action: undefined }
    case 'toggle':
      if (state.kind === 'idle') return { state: { kind: 'latched' }, action: 'start' }
      if (state.kind === 'latched') return { state: IDLE_PRESS, action: 'stop' }
      return { state, action: undefined }
    case 'release':
    case 'interrupt': {
      if (state.kind !== 'pressing') return { state, action: undefined }
      const held = event.at - state.since >= HOLD_MS
      if (!held && event.type === 'release') {
        return { state: { kind: 'latched' }, action: undefined }
      }
      // Letting go before listening began must not leave the microphone on.
      if (!held) return { state: IDLE_PRESS, action: 'cancel' }
      if (event.type === 'release' && event.listening) {
        return { state: IDLE_PRESS, action: 'stop-hold' }
      }
      return { state: IDLE_PRESS, action: event.listening ? 'stop' : 'cancel' }
    }
    case 'ended':
      return { state: IDLE_PRESS, action: undefined }
  }
}
