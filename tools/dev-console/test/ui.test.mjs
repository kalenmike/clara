import { describe, expect, it } from 'vitest'
import { formatBytes, groupStorageLocations, splitUrlText } from '../public/ui.js'

describe('splitUrlText', () => {
  it('keeps URLs as single segments between plain text runs', () => {
    expect(splitUrlText('Open http://127.0.0.1:8792/v1 and https://example.test/path now')).toEqual(
      [
        { type: 'text', value: 'Open ' },
        { type: 'url', value: 'http://127.0.0.1:8792/v1' },
        { type: 'text', value: ' and ' },
        { type: 'url', value: 'https://example.test/path' },
        { type: 'text', value: ' now' },
      ]
    )
  })

  it('returns plain text unchanged when there is no URL', () => {
    expect(splitUrlText('plain output\n')).toEqual([{ type: 'text', value: 'plain output\n' }])
    expect(splitUrlText('')).toEqual([{ type: 'text', value: '' }])
  })
})

describe('formatBytes', () => {
  it('formats zero, binary units, and large folders compactly', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(900)).toBe('900 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(20800)).toBe('20.3 KB')
    expect(formatBytes(3166809265)).toBe('2.95 GB')
    expect(formatBytes(18263081687)).toBe('17 GB')
  })
})

describe('groupStorageLocations', () => {
  it('splits Clara folders, the repository, and worktrees into separate groups', () => {
    const config = { id: 'config', kind: 'config' }
    const data = { id: 'data', kind: 'data' }
    const repository = { id: 'repository', kind: 'repository' }
    const first = { id: 'one', kind: 'worktree' }
    const second = { id: 'two', kind: 'worktree' }
    const unknown = { id: 'other', kind: 'mystery' }
    expect(groupStorageLocations([config, repository, data, first, unknown, second])).toEqual({
      clara: [config, data],
      repository: [repository],
      worktrees: [first, second],
      other: [unknown],
    })
  })
})
