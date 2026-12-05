/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  PAIRING_CODE_PREFIX,
  decodePairingCode,
  parsePairingInput,
  type PairingPayload,
} from '../src/index.ts'

type PairingVector = {
  note: string
  code: string
  expected: PairingPayload
  url: string
  prefixedUrl: string
}

const vector = JSON.parse(
  readFileSync(new URL('./vectors/pairing.json', import.meta.url), 'utf8')
) as PairingVector

describe('pairing conformance vector', () => {
  it('decodes the prefixed code into the expected fields', () => {
    expect(vector.code.startsWith(PAIRING_CODE_PREFIX)).toBe(true)
    expect(decodePairingCode(vector.code)).toEqual(vector.expected)
    expect(parsePairingInput(vector.code)).toEqual(vector.expected)
  })

  it('decodes an HTTPS link with a #pair= fragment', () => {
    expect(parsePairingInput(vector.url)).toEqual(vector.expected)
    expect(parsePairingInput(vector.prefixedUrl)).toEqual(vector.expected)
  })

  it('uses base64url without padding', () => {
    const encoded = vector.code.slice(PAIRING_CODE_PREFIX.length)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(encoded).not.toContain('=')
    expect(vector.expected.room).not.toBe('local')
    expect(vector.expected.grant).toBeTruthy()
    expect(vector.expected.expiresAt).toBeGreaterThan(0)
  })

  it('rejects a damaged payload', () => {
    expect(decodePairingCode(`${PAIRING_CODE_PREFIX}not base64url!`)).toBeNull()
  })
})
