import { describe, expect, it } from 'vitest'
import { highlightCode } from '@/components/code/code-highlight'

describe('highlightCode', () => {
  it.each([
    ['bash', { name: 'bash' }, 'if true; then echo "hi"; fi', 'if', '"hi"'],
    ['javascript', { name: 'javascript' }, 'const a = "hi"', 'const', '"hi"'],
    ['a filename', { filename: '/r/a.ts' }, 'const a = "hi"', 'const', '"hi"'],
  ])('colors %s', async (_, language, text, keyword, string) => {
    const tokens = await highlightCode(text, language)
    const found = tokens.map((token) => [text.slice(token.start, token.end), token.className])
    expect(found).toContainEqual([keyword, 'code-keyword'])
    expect(found).toContainEqual([string, 'code-string'])
  })

  it('returns nothing for a file it does not recognize', async () => {
    expect(await highlightCode('a', { filename: 'x.unknown' })).toEqual([])
  })
})
