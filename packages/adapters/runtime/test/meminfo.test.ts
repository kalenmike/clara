import { describe, expect, it } from 'vitest'
import { readLinuxMemory } from '../src/meminfo.ts'

describe('readLinuxMemory', () => {
  it('reads MemTotal and MemAvailable from /proc/meminfo', async () => {
    const memory = await readLinuxMemory(async () =>
      [
        'MemTotal:       25165824 kB',
        'MemFree:         7000000 kB',
        'MemAvailable:   12920422 kB',
      ].join('\n')
    )

    expect(memory).toEqual({
      totalBytes: 25_165_824 * 1024,
      freeBytes: 12_920_422 * 1024,
    })
  })

  it('falls back to MemFree without MemAvailable', async () => {
    const memory = await readLinuxMemory(async () =>
      ['MemTotal:       25165824 kB', 'MemFree:         7000000 kB'].join('\n')
    )

    expect(memory).toEqual({
      totalBytes: 25_165_824 * 1024,
      freeBytes: 7_000_000 * 1024,
    })
  })

  it('returns undefined for unreadable or incomplete files', async () => {
    expect(
      await readLinuxMemory(async () => {
        throw new Error('ENOENT')
      })
    ).toBeUndefined()
    expect(await readLinuxMemory(async () => 'MemAvailable: 1024 kB\n')).toBeUndefined()
  })
})
