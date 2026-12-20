import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const sourceRoot = fileURLToPath(new URL('../../../../packages/panel/src', import.meta.url))

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|tsx)$/.test(entry) && !/\.test\./.test(entry) ? [path] : []
  })
}

describe('panel hub API boundary', () => {
  it('ships no legacy panel API or tunnel calls', () => {
    for (const file of sources(sourceRoot)) {
      const text = readFileSync(file, 'utf8')
      expect(text, file).not.toContain('/panel/api/v1')
      expect(text, file).not.toContain('/v1/hub-panel')
      expect(text, file).not.toContain('createTunnelPanelTransport')
      expect(text, file).not.toContain('configurePanelApi')
    }
  })
})
