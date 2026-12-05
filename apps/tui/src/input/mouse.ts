import { PassThrough } from 'node:stream'

/** Button numbers the SGR mouse protocol uses for the vertical wheel. */
const WHEEL_UP = 64
const WHEEL_DOWN = 65

// eslint-disable-next-line no-control-regex -- SGR mouse reports start with ESC.
const MOUSE_SEQUENCE = /\u001b\[<(\d+);(\d+);(\d+)([Mm])/g
const MOUSE_PREFIX = '\u001b[<'

/** Enable wheel/click reporting and the SGR coordinate encoding. */
export const ENABLE_MOUSE = '\u001b[?1000h\u001b[?1006h'

/** Restore the terminal's normal mouse and coordinate modes. */
export const DISABLE_MOUSE = '\u001b[?1006l\u001b[?1000l'

/** Positive scrolls toward older lines, negative toward the newest tail. */
export type WheelDirection = 1 | -1

/** Subscribe to wheel events. Returns an unsubscribe function. */
export type WheelSource = (handler: (direction: WheelDirection) => void) => () => void

type WheelParser = (chunk: string) => void

/**
 * Build a wheel parser that survives a sequence split across stdin chunks.
 * Other mouse buttons are ignored; the caller still receives every byte.
 */
export function createWheelParser(onWheel: (direction: WheelDirection) => void): WheelParser {
  let pending = ''
  const pattern = new RegExp(MOUSE_SEQUENCE.source, MOUSE_SEQUENCE.flags)

  return (chunk) => {
    pending += chunk
    let lastEnd = 0
    let match = pattern.exec(pending)
    while (match) {
      const button = Number(match[1])
      if (button === WHEEL_UP) onWheel(1)
      else if (button === WHEEL_DOWN) onWheel(-1)
      lastEnd = pattern.lastIndex
      match = pattern.exec(pending)
    }

    const partial = pending.lastIndexOf(MOUSE_PREFIX)
    pending = partial >= lastEnd ? pending.slice(partial) : ''
    if (pending.length > 64) pending = ''
  }
}

type TtyStdin = NodeJS.ReadStream & {
  isTTY?: boolean
  setRawMode?: (enabled: boolean) => void
  ref?: () => void
  unref?: () => void
}

type MouseInput = {
  /** The stdin Ink should read; wheel sequences stay visible and harmless. */
  stdin: NodeJS.ReadStream
  subscribe: WheelSource
  dispose: () => void
}

/**
 * Forward the real terminal to Ink while observing wheel sequences. Ink already
 * drops complete mouse reports, so the bytes are passed through untouched and
 * only parsed for scrolling here.
 */
export function createMouseInput(source: TtyStdin): MouseInput {
  const stdin = new PassThrough() as unknown as TtyStdin
  stdin.isTTY = source.isTTY
  stdin.setRawMode = (enabled) => source.setRawMode?.(enabled)
  stdin.ref = () => source.ref?.()
  stdin.unref = () => source.unref?.()

  const handlers = new Set<(direction: WheelDirection) => void>()
  const parse = createWheelParser((direction) => {
    for (const handler of handlers) handler(direction)
  })

  const onData = (chunk: string | Buffer) => {
    const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    parse(text)
    if (!stdin.destroyed) stdin.write(text)
  }

  source.setEncoding?.('utf8')
  source.on('data', onData)

  return {
    stdin,
    subscribe(handler) {
      handlers.add(handler)
      return () => {
        handlers.delete(handler)
      }
    },
    dispose() {
      source.off('data', onData)
      handlers.clear()
      stdin.end()
    },
  }
}

/** Mouse reporting is on unless the person explicitly disables it. */
export function mouseEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CLARA_TUI_MOUSE !== '0'
}
