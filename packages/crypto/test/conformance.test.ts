/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  base64UrlToBytes,
  bytesToBase64Url,
  deriveV4SessionKeys,
  getCrypto,
  open,
  seal,
  utf8,
  verifyV4HelloMac,
  type EnvelopeContext,
  type V4HandshakeInput,
} from '../src/index.ts'

type KeyPairVector = {
  /** Base64url PKCS#8 private key. */
  privateKey: string
  /** Base64url raw uncompressed P-256 point. */
  publicKey: string
}

type V4Vector = {
  note: string
  protocol: number
  hkdf: {
    hash: 'SHA-256'
    staticKeyInfo: string
    labels: { c2s: string; s2c: string; mac: string }
    transcript: string
  }
  staticKey: string
  sid: string
  nonceC: string
  nonceS: string
  clientEphemeral: KeyPairVector
  hubEphemeral: KeyPairVector
  expected: {
    ecdhSharedSecret: string
    salt: string
    c2sKey: string
    s2cKey: string
    macKey: string
    helloMac: string
  }
  sealedFrame: {
    direction: 'c2s'
    seq: number
    iv: string
    plaintext: string
    aad: string
    ciphertext: string
  }
}

const vector = JSON.parse(
  readFileSync(new URL('./vectors/v4.json', import.meta.url), 'utf8')
) as V4Vector

describe('v4 conformance vector', () => {
  it('targets the current protocol version', () => {
    expect(vector.protocol).toBe(4)
    expect(vector.hkdf.hash).toBe('SHA-256')
    expect(vector.expected.ecdhSharedSecret).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('reproduces the transcript, salt, and raw HKDF key bytes', async () => {
    const subtle = getCrypto().subtle
    const transcript = utf8(
      `clara/v4|${vector.sid}|${vector.nonceC}|${vector.nonceS}|${vector.clientEphemeral.publicKey}|${vector.hubEphemeral.publicKey}`
    )
    expect(new TextDecoder().decode(transcript)).toBe(vector.hkdf.transcript)

    const clientPrivate = await importPrivateKey(vector.clientEphemeral.privateKey)
    const hubPrivate = await importPrivateKey(vector.hubEphemeral.privateKey)
    const clientPublic = await importPublicKey(vector.clientEphemeral.publicKey)
    const hubPublic = await importPublicKey(vector.hubEphemeral.publicKey)

    const clientSecret = new Uint8Array(
      await subtle.deriveBits({ name: 'ECDH', public: hubPublic }, clientPrivate, 256)
    )
    const hubSecret = new Uint8Array(
      await subtle.deriveBits({ name: 'ECDH', public: clientPublic }, hubPrivate, 256)
    )
    expect(bytesToBase64Url(clientSecret)).toBe(vector.expected.ecdhSharedSecret)
    expect(bytesToBase64Url(hubSecret)).toBe(vector.expected.ecdhSharedSecret)

    const salt = new Uint8Array(
      await subtle.digest('SHA-256', concatBytes(transcript, clientSecret))
    )
    expect(bytesToBase64Url(salt)).toBe(vector.expected.salt)

    const staticKey = base64UrlToBytes(vector.staticKey)
    expect(bytesToBase64Url(await deriveRawKey(staticKey, salt, vector.hkdf.labels.c2s))).toBe(
      vector.expected.c2sKey
    )
    expect(bytesToBase64Url(await deriveRawKey(staticKey, salt, vector.hkdf.labels.s2c))).toBe(
      vector.expected.s2cKey
    )

    const macKey = await deriveRawKey(staticKey, salt, vector.hkdf.labels.mac)
    expect(bytesToBase64Url(macKey)).toBe(vector.expected.macKey)
    expect(bytesToBase64Url(await signMac(macKey, transcript))).toBe(vector.expected.helloMac)
  })

  it('derives the same session MAC on both sides and verifies it', async () => {
    const clientInput: V4HandshakeInput = {
      staticKey: vector.staticKey,
      sid: vector.sid,
      nonceC: vector.nonceC,
      nonceS: vector.nonceS,
      ephC: vector.clientEphemeral.publicKey,
      ephS: vector.hubEphemeral.publicKey,
      privateKey: await importPrivateKey(vector.clientEphemeral.privateKey),
      peerPublicKey: vector.hubEphemeral.publicKey,
    }
    const hubInput: V4HandshakeInput = {
      ...clientInput,
      privateKey: await importPrivateKey(vector.hubEphemeral.privateKey),
      peerPublicKey: vector.clientEphemeral.publicKey,
    }

    const client = await deriveV4SessionKeys(clientInput)
    const hub = await deriveV4SessionKeys(hubInput)
    expect(client.mac).toBe(vector.expected.helloMac)
    expect(hub.mac).toBe(vector.expected.helloMac)

    await expect(verifyV4HelloMac({ ...clientInput, mac: vector.expected.helloMac })).resolves.toBe(
      true
    )
    await expect(
      verifyV4HelloMac({ ...clientInput, mac: flipFirstCharacter(client.mac) })
    ).resolves.toBe(false)
  })

  it('opens the sealed-frame vector and matches an independent encryption', async () => {
    const material = await deriveV4SessionKeys({
      staticKey: vector.staticKey,
      sid: vector.sid,
      nonceC: vector.nonceC,
      nonceS: vector.nonceS,
      ephC: vector.clientEphemeral.publicKey,
      ephS: vector.hubEphemeral.publicKey,
      privateKey: await importPrivateKey(vector.clientEphemeral.privateKey),
      peerPublicKey: vector.hubEphemeral.publicKey,
    })
    const context: EnvelopeContext = {
      sid: vector.sid,
      direction: vector.sealedFrame.direction,
      seq: vector.sealedFrame.seq,
    }
    expect(vector.sealedFrame.aad).toBe(
      `clara/v1|${vector.sid}|${vector.sealedFrame.direction}|${vector.sealedFrame.seq}`
    )

    const plaintext = base64UrlToBytes(vector.sealedFrame.plaintext)
    const opened = await open(material.keys.c2s, context, {
      iv: vector.sealedFrame.iv,
      ct: vector.sealedFrame.ciphertext,
    })
    expect(bytesToBase64Url(opened)).toBe(vector.sealedFrame.plaintext)

    const subtle = getCrypto().subtle
    const aesKey = await subtle.importKey(
      'raw',
      base64UrlToBytes(vector.expected.c2sKey),
      { name: 'AES-GCM' },
      false,
      ['encrypt']
    )
    const encrypted = new Uint8Array(
      await subtle.encrypt(
        {
          name: 'AES-GCM',
          iv: base64UrlToBytes(vector.sealedFrame.iv),
          additionalData: utf8(vector.sealedFrame.aad),
        },
        aesKey,
        plaintext
      )
    )
    expect(bytesToBase64Url(encrypted)).toBe(vector.sealedFrame.ciphertext)

    await expect(
      open(
        material.keys.c2s,
        { ...context, seq: context.seq + 1 },
        {
          iv: vector.sealedFrame.iv,
          ct: vector.sealedFrame.ciphertext,
        }
      )
    ).rejects.toThrow()
  })

  it('round-trips a fresh seal through open', async () => {
    const material = await deriveV4SessionKeys({
      staticKey: vector.staticKey,
      sid: vector.sid,
      nonceC: vector.nonceC,
      nonceS: vector.nonceS,
      ephC: vector.clientEphemeral.publicKey,
      ephS: vector.hubEphemeral.publicKey,
      privateKey: await importPrivateKey(vector.clientEphemeral.privateKey),
      peerPublicKey: vector.hubEphemeral.publicKey,
    })
    const context: EnvelopeContext = { sid: vector.sid, direction: 'c2s', seq: 0 }
    const box = await seal(material.keys.c2s, context, utf8('conformance round trip'))
    const opened = await open(material.keys.c2s, context, box)
    expect(new TextDecoder().decode(opened)).toBe('conformance round trip')
  })
})

async function importPrivateKey(pkcs8: string): Promise<CryptoKey> {
  return getCrypto().subtle.importKey(
    'pkcs8',
    base64UrlToBytes(pkcs8),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  )
}

async function importPublicKey(point: string): Promise<CryptoKey> {
  return getCrypto().subtle.importKey(
    'raw',
    base64UrlToBytes(point),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )
}

async function deriveRawKey(
  staticKey: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  info: string
): Promise<Uint8Array<ArrayBuffer>> {
  const subtle = getCrypto().subtle
  const base = await subtle.importKey('raw', staticKey, 'HKDF', false, ['deriveBits'])
  const bits = await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: utf8(info) },
    base,
    256
  )
  return new Uint8Array(bits)
}

async function signMac(
  key: Uint8Array<ArrayBuffer>,
  message: Uint8Array<ArrayBuffer>
): Promise<Uint8Array<ArrayBuffer>> {
  const subtle = getCrypto().subtle
  const hmac = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  return new Uint8Array(await subtle.sign('HMAC', hmac, message))
}

function concatBytes(...parts: Uint8Array<ArrayBufferLike>[]): Uint8Array<ArrayBuffer> {
  const length = parts.reduce((total, part) => total + part.length, 0)
  const result = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

function flipFirstCharacter(value: string): string {
  return (value[0] === 'A' ? 'B' : 'A') + value.slice(1)
}
