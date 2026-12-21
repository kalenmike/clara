import { describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  selfEntry: vi.fn<() => string>(() => ''),
}))

vi.mock('@clara/adapter-runtime', () => ({
  selfEntry: runtime.selfEntry,
}))

import { claudeAdapterDaemonEntry } from '../src/package-paths.ts'

describe('Claude adapter daemon entry', () => {
  it('uses the executable when running as a compiled adapter', () => {
    runtime.selfEntry.mockReturnValue('')
    expect(claudeAdapterDaemonEntry()).toBe(process.execPath)
  })

  it('uses the source entry when running from a checkout', () => {
    runtime.selfEntry.mockReturnValue('/repo/apps/adapters/claude/src/index.ts')
    expect(claudeAdapterDaemonEntry()).toMatch(/apps\/adapters\/claude\/src\/index\.ts$/)
  })
})
