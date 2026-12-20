import { describe, expect, it } from 'vitest'
import { fileFindStatusText } from '@/features/files/use-file-find'

describe('fileFindStatusText', () => {
  it('hides the status while the query is empty', () => {
    expect(fileFindStatusText('', 0, -1)).toBe('')
  })

  it('reports no matches and counts', () => {
    expect(fileFindStatusText('needle', 0, -1)).toBe('No matches')
    expect(fileFindStatusText('needle', 1, -1)).toBe('1 match')
    expect(fileFindStatusText('needle', 3, -1)).toBe('3 matches')
  })

  it('reports the current position of an active match', () => {
    expect(fileFindStatusText('needle', 3, 0)).toBe('1 of 3')
    expect(fileFindStatusText('needle', 3, 2)).toBe('3 of 3')
  })
})
