import { createHash } from 'node:crypto'
import { InvalidTranscriptInputError } from './errors.ts'
import type { JsonObject, JsonValue } from './types.ts'

function hashText(text: string): string {
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`
}

export function sha256Hex(bytes: string | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Canonical JSON: object keys sorted recursively, no insignificant whitespace. */
export function canonicalJson(value: JsonValue): string {
  if (value === null) return 'null'
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'number') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const entries = Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
  return `{${entries.join(',')}}`
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

/** Validate and normalize a JSON-compatible input value. */
export function normalizeJsonValue(value: unknown, label = 'value'): JsonValue {
  const seen = new Set<object>()

  const visit = (current: unknown, path: string): JsonValue => {
    if (current === null) return null
    if (typeof current === 'string' || typeof current === 'boolean') return current
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) {
        throw new InvalidTranscriptInputError(`${path} must be a finite JSON number`)
      }
      return Object.is(current, -0) ? 0 : current
    }
    if (Array.isArray(current)) {
      if (seen.has(current)) {
        throw new InvalidTranscriptInputError(`${path} contains a circular reference`)
      }
      seen.add(current)
      const result = current.map((item, index) => visit(item, `${path}[${index}]`))
      seen.delete(current)
      return result
    }
    if (typeof current === 'object' && isPlainObject(current)) {
      if (seen.has(current)) {
        throw new InvalidTranscriptInputError(`${path} contains a circular reference`)
      }
      seen.add(current)
      const result: JsonObject = {}
      for (const [key, entry] of Object.entries(current)) {
        if (entry === undefined) {
          throw new InvalidTranscriptInputError(`${path}.${key} is undefined`)
        }
        result[key] = visit(entry, `${path}.${key}`)
      }
      seen.delete(current)
      return result
    }
    throw new InvalidTranscriptInputError(`${path} is not JSON-serializable`)
  }

  const normalized = visit(value, label)
  // Round-trip through canonical JSON so stored payloads have stable key order.
  return JSON.parse(canonicalJson(normalized)) as JsonValue
}

export function hashCanonicalValue(value: JsonValue): string {
  return hashText(canonicalJson(value))
}

/** Content hash an ingest service can compare against stored message records. */
export function hashMessageContent(message: unknown): string {
  const normalized = normalizeJsonValue(message, 'message')
  return hashCanonicalValue(normalized)
}

export function computeRecordChecksum(recordWithoutChecksum: {
  version: number
  sequence: number
  kind: 'message' | 'history-op'
  id: string
  recordedAt: number
  content: unknown
}): string {
  const content = recordWithoutChecksum.content as JsonValue
  return hashText(canonicalJson({ ...recordWithoutChecksum, content }))
}
