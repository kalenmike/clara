import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { serveRegistry } from '../src/serve.ts'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'clara-registry-serve-'))
  const dir = join(root, 'registry')
  mkdirSync(join(dir, 'v1'), { recursive: true })
  writeFileSync(join(dir, 'v1/index.json'), '{}\n')
  return {
    dir,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

async function listening(server: Server): Promise<number> {
  if (!server.listening) {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve)
      server.once('error', reject)
    })
  }
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a TCP address')
  return address.port
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('serveRegistry', () => {
  it('derives the root URL origin from the Host header on a wildcard listener', async () => {
    const fx = fixture()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const server = serveRegistry({ dir: fx.dir, host: '0.0.0.0', port: 0 })
    try {
      const port = await listening(server)
      const response = await fetch(`http://127.0.0.1:${port}/`)
      const text = await response.text()
      expect(text).toBe(`Clara registry\n\nhttp://127.0.0.1:${port}/v1/index.json\n`)
      expect(text).not.toContain('0.0.0.0')
      expect(log).toHaveBeenCalledWith(`Clara dev registry: http://127.0.0.1:${port}/v1`)
      expect(log).toHaveBeenCalledWith(
        `Add it with: clara registry add dev http://127.0.0.1:${port}/v1 --trusted`
      )
      expect(log).toHaveBeenCalledWith(`Listening on http://0.0.0.0:${port}`)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('no authentication'))
    } finally {
      await close(server)
      fx.cleanup()
    }
  })

  it('uses publicUrl for the root URL and advertised registry URL', async () => {
    const fx = fixture()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const server = serveRegistry({
      dir: fx.dir,
      host: '127.0.0.1',
      port: 0,
      publicUrl: 'https://registry.example.test/v1',
    })
    try {
      const port = await listening(server)
      const response = await fetch(`http://127.0.0.1:${port}/`)
      const text = await response.text()
      expect(text).toBe('Clara registry\n\nhttps://registry.example.test/v1/index.json\n')
      expect(log).toHaveBeenCalledWith('Clara dev registry: https://registry.example.test/v1')
      expect(log).toHaveBeenCalledWith(
        'Add it with: clara registry add dev https://registry.example.test/v1 --trusted'
      )
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Listening on'))
    } finally {
      await close(server)
      fx.cleanup()
    }
  })
})
