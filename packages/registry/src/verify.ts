/** SHA-256 and Ed25519 helpers for the registry hash chain. */

import { createHash, createPublicKey, timingSafeEqual, verify, type KeyObject } from 'node:crypto'
import { REGISTRY_SHA256_PATTERN } from './types.ts'

export class RegistryHashError extends Error {
  readonly expected: string
  readonly actual: string

  constructor(expected: string, actual: string, label = 'document') {
    super(`The ${label} hash did not match (expected ${expected}, got ${actual}).`)
    this.name = 'RegistryHashError'
    this.expected = expected
    this.actual = actual
  }
}

export class RegistrySignatureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RegistrySignatureError'
  }
}

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Compare the SHA-256 of `bytes` with an expected hex digest. */
export function verifySha256(
  bytes: Uint8Array | string,
  expected: string,
  label = 'document'
): void {
  const normalized = expected.toLowerCase()
  if (!REGISTRY_SHA256_PATTERN.test(normalized)) {
    throw new RegistrySignatureError(`The ${label} has an invalid SHA-256 digest.`)
  }
  const actual = sha256Hex(bytes)
  const left = Buffer.from(actual, 'hex')
  const right = Buffer.from(normalized, 'hex')
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new RegistryHashError(normalized, actual, label)
  }
}

/** Load a PEM or base64 SPKI Ed25519 public key. Throws on invalid input. */
export function parsePublicKey(value: string): KeyObject {
  const text = value.trim()
  if (!text) throw new RegistrySignatureError('The registry public key is empty.')
  let key: KeyObject
  if (text.includes('BEGIN PUBLIC KEY')) {
    try {
      key = createPublicKey(text)
    } catch {
      throw new RegistrySignatureError('The registry public key is not valid PEM.')
    }
  } else {
    try {
      const der = Buffer.from(text, 'base64')
      if (der.length === 0) throw new Error('empty')
      key = createPublicKey({ key: der, format: 'der', type: 'spki' })
    } catch {
      throw new RegistrySignatureError('The registry public key is not valid base64 SPKI.')
    }
  }
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new RegistrySignatureError('The registry public key must be Ed25519.')
  }
  return key
}

export function isValidPublicKey(value: string): boolean {
  try {
    parsePublicKey(value)
    return true
  } catch {
    return false
  }
}

/**
 * Verify a detached Ed25519 signature over the exact document bytes.
 * The signature is base64 (the `.sig` file format).
 */
export function verifyDetachedSignature(
  bytes: Uint8Array,
  signature: string | Uint8Array,
  publicKey: string
): boolean {
  const key = parsePublicKey(publicKey)
  const raw = typeof signature === 'string' ? decodeBase64(signature) : Buffer.from(signature)
  try {
    return verify(null, Buffer.from(bytes), key, raw)
  } catch {
    return false
  }
}

/** Verify and throw a clear error when a signature does not match. */
export function assertDetachedSignature(
  bytes: Uint8Array,
  signature: string | Uint8Array,
  publicKey: string,
  label = 'document'
): void {
  if (!verifyDetachedSignature(bytes, signature, publicKey)) {
    throw new RegistrySignatureError(`The ${label} signature did not match.`)
  }
}

function decodeBase64(value: string): Buffer {
  const text = value.trim()
  if (!text) throw new RegistrySignatureError('The registry signature is empty.')
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(text)) {
    throw new RegistrySignatureError('The registry signature is not valid base64.')
  }
  return Buffer.from(text, 'base64')
}
