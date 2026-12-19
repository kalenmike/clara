import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { panelAssetsRoot, servePanel } from '../src/serve/panel.ts'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-panel-serve-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('panel service entrypoint', () => {
  it('exports servePanel for the hidden __serve panel command', () => {
    expect(typeof servePanel).toBe('function')
  })

  it('uses CLARA_PANEL_ASSETS_DIR for packaged and source asset builds', () => {
    const dir = tempDir()
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<!doctype html>')
    expect(panelAssetsRoot({ CLARA_PANEL_ASSETS_DIR: dir })).toBe(dir)
    expect(panelAssetsRoot({ CLARA_PANEL_ASSETS_DIR: join(dir, 'missing') })).toBeUndefined()
  })
})
