import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  fetchCoreRelease,
  parseCoreReleaseManifest,
  verifyManifestSignature,
} from '../src/manifest.ts'

const keyPair = generateKeyPairSync('ed25519')
const privateKey = keyPair.privateKey
const publicPem = keyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
const publicSpki = keyPair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

function wire(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    generatedAt: '2026-11-15T00:00:00.000Z',
    version: '0.2.0',
    tag: 'v0.2.0',
    publishedAt: '2026-11-15T00:00:00.000Z',
    artifacts: {
      'linux-x64': {
        url: 'https://example.test/clara-linux-x64.tar.gz',
        sha256: 'a'.repeat(64),
        size: 10,
      },
    },
    ...overrides,
  }
}

function parse(value: Record<string, unknown>) {
  return parseCoreReleaseManifest(Buffer.from(JSON.stringify(value)))
}

describe('core release manifest', () => {
  it('accepts the signed core installer projection', () => {
    const value = parse(wire())
    expect(value.version).toBe('0.2.0')
    expect(value.artifacts['linux-x64']?.size).toBe(10)
  })

  it('rejects unknown schemas, versions, and insecure URLs', () => {
    expect(() => parse(wire({ schemaVersion: 2 }))).toThrow()
    expect(() => parse(wire({ version: 'latest' }))).toThrow()
    expect(() =>
      parse(
        wire({
          artifacts: {
            'linux-x64': { url: 'http://example.test/a', sha256: 'a'.repeat(64), size: 10 },
          },
        })
      )
    ).toThrow()
    expect(() =>
      parseCoreReleaseManifest(
        Buffer.from(
          JSON.stringify(
            wire({
              artifacts: {
                'linux-x64': { url: 'http://example.test/a', sha256: 'a'.repeat(64), size: 10 },
              },
            })
          )
        ),
        { allowInsecure: true }
      )
    ).not.toThrow()
  })

  it('accepts HTTP artifact URLs on loopback and private-network hosts', () => {
    for (const host of ['127.0.0.1', 'localhost', '[::1]', '192.168.1.20', '100.64.1.2']) {
      expect(
        parse(
          wire({
            artifacts: {
              'linux-x64': {
                url: `http://${host}:8799/v1/artifacts/core/clara-linux-x64.tar.gz`,
                sha256: 'a'.repeat(64),
                size: 10,
              },
            },
          })
        ).artifacts['linux-x64']?.url
      ).toContain(host)
    }
    expect(() =>
      parse(
        wire({
          artifacts: {
            'linux-x64': { url: 'http://example.test/a', sha256: 'a'.repeat(64), size: 10 },
          },
        })
      )
    ).toThrow(/must use https/)
  })

  it('rejects an empty artifact list and bad sizes', () => {
    expect(() => parse(wire({ artifacts: {} }))).toThrow()
    expect(() =>
      parse(
        wire({
          artifacts: {
            'linux-x64': { url: 'https://example.test/a', sha256: 'a'.repeat(64), size: 0 },
          },
        })
      )
    ).toThrow()
  })

  it('verifies an Ed25519 signature over the exact bytes', () => {
    const bytes = Buffer.from(JSON.stringify(wire()))
    const signature = sign(null, bytes, privateKey)
    expect(verifyManifestSignature(bytes, signature, publicPem)).toBe(true)
    // The registry publishes the public key as base64 SPKI, not PEM.
    expect(verifyManifestSignature(bytes, signature, publicSpki)).toBe(true)
    expect(verifyManifestSignature(bytes, signature, `${publicSpki}\n`)).toBe(true)
    expect(verifyManifestSignature(Buffer.from(`${bytes} `), signature, publicSpki)).toBe(false)
    expect(verifyManifestSignature(bytes, signature, 'not-a-key')).toBe(false)
  })

  it('fetches and verifies the signed projection', async () => {
    const bytes = Buffer.from(JSON.stringify(wire()))
    const signature = sign(null, bytes, privateKey)
    const fetchImpl = (async (input: string | URL | Request) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === 'https://registry.test/v1/core/install.json') {
        return new Response(bytes, { status: 200 })
      }
      if (url === 'https://registry.test/v1/core/install.json.sig') {
        return new Response(signature.toString('base64'), { status: 200 })
      }
      return new Response('missing', { status: 404 })
    }) as typeof fetch
    const fetched = await fetchCoreRelease({
      baseUrl: 'https://registry.test/v1',
      publicKey: publicSpki,
      fetchImpl,
    })
    expect(fetched.manifest.version).toBe('0.2.0')
    expect(fetched.bytes).toEqual(bytes)
  })

  it('fetches a signed projection over loopback HTTP without an insecure override', async () => {
    const bytes = Buffer.from(
      JSON.stringify(
        wire({
          artifacts: {
            'linux-x64': {
              url: 'http://127.0.0.1:8799/v1/artifacts/core/clara-linux-x64.tar.gz',
              sha256: 'a'.repeat(64),
              size: 10,
            },
          },
        })
      )
    )
    const signature = sign(null, bytes, privateKey)
    const fetchImpl = (async (input: string | URL | Request) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.endsWith('/core/install.json.sig')) {
        return new Response(signature.toString('base64'), { status: 200 })
      }
      return new Response(bytes, { status: 200 })
    }) as typeof fetch
    const fetched = await fetchCoreRelease({
      baseUrl: 'http://127.0.0.1:8799/v1',
      publicKey: publicSpki,
      fetchImpl,
    })
    expect(fetched.manifest.version).toBe('0.2.0')
  })

  it('rejects a bad signature and requires a public key', async () => {
    const bytes = Buffer.from(JSON.stringify(wire()))
    const fetchImpl = (async (input: string | URL | Request) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.endsWith('.sig')) return new Response(Buffer.alloc(64).toString('base64'))
      return new Response(bytes, { status: 200 })
    }) as typeof fetch
    await expect(
      fetchCoreRelease({ baseUrl: 'https://registry.test/v1', publicKey: publicPem, fetchImpl })
    ).rejects.toThrow(/signature/)
    await expect(
      fetchCoreRelease({ baseUrl: 'https://registry.test/v1', publicKey: ' ', fetchImpl })
    ).rejects.toThrow(/public key/)
  })
})
