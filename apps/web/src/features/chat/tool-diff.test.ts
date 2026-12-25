import { describe, expect, it } from 'vitest'
import { diffWithGaps } from '@/features/chat/tool-diff'

const HEADER = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n'
// Line 3 was edited, and a line after 7 was removed, in a file of ten lines.
const PATCH = `${HEADER}@@ -3 +3 @@\n-old\n+l3\n@@ -8 +7,0 @@\n-removed\n`
const CONTENT = 'l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\nl9\nl10\n'
const none = new Set<number>()

function rows(...args: Parameters<typeof diffWithGaps>) {
  return diffWithGaps(...args)?.diff.lines.map((line) =>
    line.kind === 'gap' ? (line.gap ? `gap ${line.gap.id}:${line.gap.count}` : 'gap') : line.text
  )
}

describe('diffWithGaps', () => {
  it('counts the lines before, between, and after the hunks', () => {
    expect(rows(PATCH, { content: CONTENT, truncated: false }, none)).toEqual([
      'gap 0:2',
      'old',
      'l3',
      'gap 1:4',
      'removed',
      'gap 2:3',
    ])
  })

  it('opens one gap with its line numbers, leaving the counts alone', () => {
    const diff = diffWithGaps(PATCH, { content: CONTENT, truncated: false }, new Set([1]))!.diff

    expect(
      diff.lines.filter((line) => line.revealed).map((line) => [line.number, line.text])
    ).toEqual([
      [4, 'l4'],
      [5, 'l5'],
      [6, 'l6'],
      [7, 'l7'],
    ])
    expect(diff).toMatchObject({ additions: 1, deletions: 2 })
  })

  it('rebuilds the whole file when everything is open', () => {
    const diff = diffWithGaps(PATCH, { content: CONTENT, truncated: false }, 'all')!.diff
    const now = diff.lines.filter((line) => line.kind !== 'removed').map((line) => line.text)

    expect(`${now.join('\n')}\n`).toBe(CONTENT)
  })

  it('keeps plain gaps without the file', () => {
    expect(rows(PATCH, undefined, 'all')).toEqual(['old', 'l3', 'gap', 'removed'])
  })

  it('refuses a file that no longer matches the patch', () => {
    const changed = { content: CONTENT.replace('l3', 'newer'), truncated: false }
    expect(diffWithGaps(PATCH, changed, 'all')?.stale).toBe(true)
    expect(rows(PATCH, changed, 'all')).toEqual(['old', 'l3', 'gap', 'removed'])
    expect(diffWithGaps(PATCH, { content: 'l1\n', truncated: false }, 'all')?.stale).toBe(true)
  })

  it('opens a cut file as far as it was read', () => {
    const cut = { content: 'l1\nl2\nl3\nl4\nl5\nl', truncated: true }
    expect(rows(PATCH, cut, none)).toEqual([
      'gap 0:2',
      'old',
      'l3',
      'gap 1:undefined',
      'removed',
      'gap',
    ])
    expect(rows(PATCH, cut, 'all')).toEqual([
      'l1',
      'l2',
      'old',
      'l3',
      'l4',
      'l5',
      'gap',
      'removed',
      'gap',
    ])
  })

  it('handles Windows line endings and rejects a cut patch', () => {
    const patch = `${HEADER}@@ -2 +2 @@\n-x\r\n+b\r\n`
    expect(rows(patch, { content: 'a\r\nb\r\nc\r\n', truncated: false }, 'all')).toEqual([
      'a',
      'x',
      'b',
      'c',
    ])
    expect(diffWithGaps(`${HEADER}@@ -1,9 +1,9 @@\n a`, undefined, none)).toBeUndefined()
  })
})
