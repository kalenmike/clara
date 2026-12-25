import type { VoiceSpeechEvent, VoiceSpeechRequest } from '@clara/api-contract'
import { ClaraApiError } from './errors.ts'
import type { RequestOptions } from './types.ts'

/** Upper bound for one NDJSON event line so a broken stream cannot grow forever. */
const MAX_EVENT_BYTES = 8 * 1024 * 1024
const encoder = new TextEncoder()

export type VoiceSpeechStreamOptions = {
  readonly signal?: AbortSignal
  /** Reports every response body chunk, including keepalive-free NDJSON lines. */
  readonly onActivity?: () => void
}

/** Parse one NDJSON line from the hub speech stream. Blank lines are ignored. */
export function parseVoiceSpeechLine(line: string): VoiceSpeechEvent | undefined {
  const trimmed = line.trim()
  if (!trimmed) return undefined
  let value: unknown
  try {
    value = JSON.parse(trimmed) as unknown
  } catch {
    throw new Error('The speech stream sent an event that is not valid JSON.')
  }
  const event = parseVoiceSpeechEvent(value)
  if (!event) throw new Error('The speech stream sent an event Clara cannot read.')
  return event
}

/**
 * Read NDJSON speech events from a streaming response body. Partial lines are
 * buffered across chunks; breaking out of the iterator cancels the body so an
 * E2EE transport sends `http.abort` and the hub stops the spoken utterance.
 */
export async function* parseVoiceSpeechStream(
  body: ReadableStream<Uint8Array>,
  options: VoiceSpeechStreamOptions = {}
): AsyncIterable<VoiceSpeechEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let completed = false
  try {
    while (true) {
      if (options.signal?.aborted) throw abortError(options.signal)
      const { done, value } = await reader.read()
      if (done) break
      options.onActivity?.()
      buffer += decoder.decode(value, { stream: true })
      if (buffer.length > MAX_EVENT_BYTES && !buffer.includes('\n')) {
        throw new Error('The speech stream sent an event that is too large.')
      }
      let boundary = buffer.indexOf('\n')
      while (boundary >= 0) {
        const line = buffer.slice(0, boundary).replace(/\r$/, '')
        buffer = buffer.slice(boundary + 1)
        if (encoder.encode(line).byteLength > MAX_EVENT_BYTES) {
          throw new Error('The speech stream sent an event that is too large.')
        }
        const event = parseVoiceSpeechLine(line)
        if (event) yield event
        boundary = buffer.indexOf('\n')
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) {
      if (encoder.encode(buffer).byteLength > MAX_EVENT_BYTES) {
        throw new Error('The speech stream sent an event that is too large.')
      }
      const event = parseVoiceSpeechLine(buffer)
      if (event) yield event
    }
    completed = true
  } finally {
    if (!completed) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export async function* streamVoiceSpeech(
  fetchImpl: typeof globalThis.fetch,
  baseUrl: string,
  defaultHeaders: Headers,
  input: VoiceSpeechRequest,
  options: RequestOptions = {}
): AsyncIterable<VoiceSpeechEvent> {
  const url = new URL('/v1/voice/speech', baseUrl)
  const headers = new Headers(defaultHeaders)
  if (options.headers) {
    for (const [name, value] of new Headers(options.headers)) headers.set(name, value)
  }
  headers.set('content-type', 'application/json')
  headers.set('accept', 'application/x-ndjson')

  const response = await fetchImpl(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
    ...(options.signal ? { signal: options.signal } : {}),
  })
  if (!response.ok) throw await ClaraApiError.from(response)
  if (!response.body) return
  yield* parseVoiceSpeechStream(response.body, {
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.onActivity ? { onActivity: options.onActivity } : {}),
  })
}

function parseVoiceSpeechEvent(value: unknown): VoiceSpeechEvent | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.utteranceId !== 'string' || !value.utteranceId) return undefined
  switch (value.type) {
    case 'started': {
      if (value.output !== 'device' && value.output !== 'stream') return undefined
      if (!isPositiveInteger(value.sampleRate)) return undefined
      if (typeof value.format !== 'string' || !value.format) return undefined
      if (value.channels !== undefined && !isPositiveInteger(value.channels)) return undefined
      return value as unknown as VoiceSpeechEvent
    }
    case 'segment': {
      if (!isNonNegativeInteger(value.index)) return undefined
      if (typeof value.text !== 'string') return undefined
      if (
        !isNonNegativeNumber(value.start) ||
        !isNonNegativeNumber(value.duration) ||
        !isNonNegativeNumber(value.sourceStart) ||
        !isNonNegativeNumber(value.sourceEnd) ||
        !Array.isArray(value.words)
      ) {
        return undefined
      }
      if (
        !value.words.every(
          (word) =>
            isRecord(word) &&
            typeof word.text === 'string' &&
            isNonNegativeNumber(word.start) &&
            isNonNegativeNumber(word.end) &&
            isNonNegativeNumber(word.startOffset) &&
            isNonNegativeNumber(word.endOffset)
        )
      ) {
        return undefined
      }
      return value as unknown as VoiceSpeechEvent
    }
    case 'audio': {
      if (!isNonNegativeInteger(value.seq)) return undefined
      if (!isNonNegativeNumber(value.timestamp)) return undefined
      if (typeof value.encoding !== 'string' || !value.encoding) return undefined
      if (!isPositiveInteger(value.sampleRate) || !isPositiveInteger(value.channels))
        return undefined
      if (typeof value.data !== 'string') return undefined
      return value as unknown as VoiceSpeechEvent
    }
    case 'ended':
    case 'cancelled':
      return value as unknown as VoiceSpeechEvent
    case 'error': {
      if (typeof value.code !== 'string' || !value.code) return undefined
      if (typeof value.message !== 'string') return undefined
      return value as unknown as VoiceSpeechEvent
    }
    default:
      return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function abortError(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason
  return new DOMException('The operation was aborted', 'AbortError')
}
