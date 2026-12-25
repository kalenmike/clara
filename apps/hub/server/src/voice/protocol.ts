import type {
  VoiceSpeechAudioEvent,
  VoiceSpeechEvent,
  VoiceSpeechOutput,
  VoiceSpeechSegmentEvent,
  VoiceSpeechWord,
} from '@clara/api-contract'

const MAX_AUDIO_HEADER_BYTES = 64 * 1024
const utf8 = new TextDecoder('utf-8', { fatal: true })

export class VoiceProtocolError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'VoiceProtocolError'
    this.code = code
  }
}

export type EventDefaults = {
  output: VoiceSpeechOutput
  sampleRate: number
  format: string
  channels: number
}

export function blabStartFrame(
  utteranceId: string,
  voice: string,
  speed: number,
  output: VoiceSpeechOutput
): string {
  return JSON.stringify({ type: 'start', utteranceId, voice, speed, output })
}

export function blabAppendFrame(utteranceId: string, text: string): string {
  return JSON.stringify({ type: 'append', utteranceId, text })
}

export function blabEndFrame(utteranceId: string): string {
  return JSON.stringify({ type: 'end', utteranceId })
}

export function blabStopFrame(utteranceId: string): string {
  return JSON.stringify({ type: 'stop', utteranceId })
}

/**
 * Turn one Blab text event into the normalized client event. Unknown event
 * types return `undefined` so newer Blab servers can add events safely.
 */
export function normalizeBlabEvent(
  fallbackId: string,
  text: string,
  defaults: EventDefaults
): VoiceSpeechEvent | undefined {
  let value: unknown
  try {
    value = JSON.parse(text) as unknown
  } catch {
    throw new VoiceProtocolError('invalid-event', 'Blab sent an event Clara cannot read.')
  }
  if (!isRecord(value) || typeof value.type !== 'string') {
    throw new VoiceProtocolError('invalid-event', 'Blab sent an event Clara cannot read.')
  }

  switch (value.type) {
    case 'started': {
      const output = parseOutput(value.output)
      const sampleRate = positiveInteger(value.sampleRate)
      const format = parseFormat(value.format)
      if (output === undefined || sampleRate === undefined || format === undefined) {
        throw invalidEvent()
      }
      const channels =
        value.channels === undefined || value.channels === null
          ? defaults.channels
          : positiveInteger(value.channels)
      return {
        type: 'started',
        utteranceId: eventUtterance(fallbackId, value.utteranceId),
        output,
        sampleRate,
        format,
        ...(channels ? { channels } : {}),
      }
    }
    case 'segment': {
      const index = nonNegativeInteger(value.index)
      const textValue = stringValue(value.text)
      const start = nonNegativeNumber(value.start)
      const duration = nonNegativeNumber(value.duration)
      const sourceStart = nonNegativeNumber(value.sourceStart)
      const sourceEnd = nonNegativeNumber(value.sourceEnd)
      const words = parseWords(value.words)
      if (
        index === undefined ||
        textValue === undefined ||
        start === undefined ||
        duration === undefined ||
        sourceStart === undefined ||
        sourceEnd === undefined ||
        words === undefined
      ) {
        throw invalidEvent()
      }
      const event: VoiceSpeechSegmentEvent = {
        type: 'segment',
        utteranceId: eventUtterance(fallbackId, value.utteranceId),
        index,
        text: textValue,
        start,
        duration,
        sourceStart,
        sourceEnd,
        words,
      }
      return event
    }
    case 'ended':
      return { type: 'ended', utteranceId: eventUtterance(fallbackId, value.utteranceId) }
    case 'cancelled':
      return { type: 'cancelled', utteranceId: eventUtterance(fallbackId, value.utteranceId) }
    case 'error': {
      const code = trimmedString(value.code)
      const message = stringValue(value.message)
      if (!code || message === undefined) throw invalidEvent()
      return {
        type: 'error',
        utteranceId: eventUtterance(fallbackId, value.utteranceId),
        code,
        message,
      }
    }
    default:
      return undefined
  }
}

/**
 * Decode one reserved Blab binary audio frame:
 * 4-byte big-endian header length, UTF-8 JSON header, audio payload bytes.
 */
export function decodeBlabAudioFrame(
  data: Buffer,
  expectedUtteranceId: string
): VoiceSpeechAudioEvent {
  if (data.byteLength < 4) throw invalidFrame()
  const headerLength = data.readUInt32BE(0)
  if (
    headerLength <= 0 ||
    headerLength > MAX_AUDIO_HEADER_BYTES ||
    headerLength + 4 > data.byteLength
  ) {
    throw invalidFrame()
  }
  let header: unknown
  try {
    header = JSON.parse(utf8.decode(data.subarray(4, 4 + headerLength))) as unknown
  } catch {
    throw invalidFrame()
  }
  if (!isRecord(header)) throw invalidFrame()
  const utteranceId = trimmedString(header.utteranceId)
  const seq = nonNegativeInteger(header.seq)
  const encoding = trimmedString(header.encoding)
  const sampleRate = positiveInteger(header.sampleRate)
  const channels = positiveInteger(header.channels)
  const timestamp = nonNegativeNumber(header.timestamp)
  if (
    !utteranceId ||
    utteranceId !== expectedUtteranceId ||
    seq === undefined ||
    !encoding ||
    sampleRate === undefined ||
    channels === undefined ||
    timestamp === undefined
  ) {
    throw invalidFrame()
  }
  return {
    type: 'audio',
    utteranceId,
    seq,
    timestamp,
    encoding,
    sampleRate,
    channels,
    data: data.subarray(4 + headerLength).toString('base64'),
  }
}

function parseWords(value: unknown): VoiceSpeechWord[] | undefined {
  if (!Array.isArray(value)) return undefined
  const words: VoiceSpeechWord[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return undefined
    const text = stringValue(entry.text)
    const start = nonNegativeNumber(entry.start)
    const end = nonNegativeNumber(entry.end)
    const startOffset = nonNegativeNumber(entry.startOffset)
    const endOffset = nonNegativeNumber(entry.endOffset)
    if (
      text === undefined ||
      start === undefined ||
      end === undefined ||
      startOffset === undefined ||
      endOffset === undefined
    ) {
      return undefined
    }
    words.push({ text, start, end, startOffset, endOffset })
  }
  return words
}

function parseOutput(value: unknown): VoiceSpeechOutput | undefined {
  return value === 'device' || value === 'stream' ? value : undefined
}

function parseFormat(value: unknown): string | undefined {
  const direct = trimmedString(value)
  if (direct) return direct
  if (isRecord(value)) return trimmedString(value.encoding)
  return undefined
}

function eventUtterance(fallbackId: string, reported: unknown): string {
  return trimmedString(reported) ?? fallbackId
}

function invalidEvent(): VoiceProtocolError {
  return new VoiceProtocolError('invalid-event', 'Blab sent an event Clara cannot read.')
}

function invalidFrame(): VoiceProtocolError {
  return new VoiceProtocolError(
    'invalid-audio-frame',
    'Blab sent an audio frame Clara cannot read.'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function trimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined
}

function nonNegativeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined
}

function nonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}
