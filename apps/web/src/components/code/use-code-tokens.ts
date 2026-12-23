import { useEffect, useState } from 'react'

import type { CodeToken } from '@/components/code/code-highlight'

/** Coloring blocks the page while it parses, so very large text stays plain. */
const MAX_HIGHLIGHT_LENGTH = 100_000

const NO_TOKENS: readonly CodeToken[] = []

/**
 * Syntax tokens for a text, empty until they are ready. The parser and each
 * language load on first use, so text always renders plain first.
 */
export function useCodeTokens(
  text: string,
  language: { filename: string } | { name: string }
): readonly CodeToken[] {
  const filename = 'filename' in language ? language.filename : undefined
  const name = 'name' in language ? language.name : undefined
  const [result, setResult] = useState<{ key: string; tokens: readonly CodeToken[] }>()
  const key = `${filename ?? ''}\n${name ?? ''}\n${text}`

  useEffect(() => {
    if (!text || text.length > MAX_HIGHLIGHT_LENGTH) return
    let cancelled = false
    import('@/components/code/code-highlight')
      .then(({ highlightCode }) =>
        highlightCode(text, filename !== undefined ? { filename } : { name: name ?? '' })
      )
      .then((tokens) => {
        if (!cancelled) setResult({ key, tokens })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [filename, key, name, text])

  return result?.key === key ? result.tokens : NO_TOKENS
}
