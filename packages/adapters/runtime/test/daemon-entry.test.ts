import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const service = vi.hoisted(() => ({
  selfEntry: vi.fn<() => string>(() => ''),
}))

vi.mock('../src/service.ts', () => ({
  selfEntry: service.selfEntry,
}))

import { adapterDaemonEntry } from '../src/daemon-entry.ts'

describe('adapter daemon entry', () => {
  const directory = mkdtempSync(join(tmpdir(), 'clara-daemon-entry-'))
  const moduleUrl = pathToFileURL(join(directory, 'install.ts')).href

  afterEach(() => rmSync(join(directory, 'index.js'), { force: true }))

  it('uses the executable when running as a compiled adapter', () => {
    service.selfEntry.mockReturnValue('')
    expect(adapterDaemonEntry(moduleUrl)).toBe(process.execPath)
  })

  it('uses the source entry when running from a checkout', () => {
    service.selfEntry.mockReturnValue('/repo/apps/adapters/claude/src/index.ts')
    expect(adapterDaemonEntry(moduleUrl)).toBe(join(directory, 'index.ts'))
  })

  it('prefers the built entry beside the module', () => {
    service.selfEntry.mockReturnValue('/repo/apps/adapters/claude/dist/index.js')
    writeFileSync(join(directory, 'index.js'), '')
    expect(adapterDaemonEntry(moduleUrl)).toBe(join(directory, 'index.js'))
  })
})
