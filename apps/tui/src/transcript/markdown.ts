/**
 * One display line produced by the markdown-lite renderer. Formatting stays
 * intentionally small: inline markers become plain text, headings keep a bold
 * flag, and fenced code lines carry a dim tone.
 */
export type MarkdownLine = {
  text: string
  bold?: boolean
  tone?: 'dim'
}

/**
 * Render the markdown subset Clara transcripts use into plain, styled lines.
 * Paragraphs survive as separate entries, bullets become `•`, headings become
 * bold, inline code loses its backticks, and links read as `label (url)`.
 */
export function renderMarkdown(text: string): MarkdownLine[] {
  const source = text.replace(/\r\n?/g, '\n')
  if (source.trim() === '') return []

  const out: MarkdownLine[] = []
  let paragraph: string[] = []
  let inFence = false
  let lastKind: 'none' | 'paragraph' | 'bullet' | 'quote' | 'heading' | 'code' = 'none'

  const separate = (kind: typeof lastKind) => {
    if (out.length === 0) return
    if (out[out.length - 1]!.text === '') return
    if (kind === 'bullet' && lastKind === 'bullet') return
    out.push({ text: '' })
  }

  const flushParagraph = () => {
    if (paragraph.length === 0) return
    const joined = paragraph.join(' ').replace(/\s+/g, ' ').trim()
    paragraph = []
    if (joined === '') return
    separate('paragraph')
    out.push({ text: inline(joined) })
    lastKind = 'paragraph'
  }

  for (const rawLine of source.split('\n')) {
    const line = rawLine
    const trimmed = line.trim()

    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      flushParagraph()
      if (!inFence) separate('code')
      inFence = !inFence
      lastKind = 'code'
      continue
    }

    if (inFence) {
      out.push({ text: line, tone: 'dim' })
      lastKind = 'code'
      continue
    }

    if (trimmed === '') {
      flushParagraph()
      continue
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      flushParagraph()
      separate('heading')
      out.push({ text: inline(heading[2]!.trim()), bold: true })
      lastKind = 'heading'
      continue
    }

    const bullet = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (bullet) {
      flushParagraph()
      separate('bullet')
      const indent = bullet[1] ?? ''
      const marker = /^\d/.test(bullet[2]!) ? bullet[2]! : '•'
      out.push({ text: `${indent}${marker} ${inline(bullet[3]!.trim())}` })
      lastKind = 'bullet'
      continue
    }

    const quote = /^>\s?(.*)$/.exec(line)
    if (quote) {
      flushParagraph()
      separate('quote')
      out.push({ text: `│ ${inline(quote[1]!.trim())}`, tone: 'dim' })
      lastKind = 'quote'
      continue
    }

    paragraph.push(trimmed)
  }

  flushParagraph()

  while (out.length > 0 && out[out.length - 1]!.text === '') out.pop()
  while (out.length > 0 && out[0]!.text === '') out.shift()
  return out
}

/** Replace inline markdown with the closest readable plain text. */
function inline(text: string): string {
  return text
    .replace(
      /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
      (_match: string, alt: string, url: string) => (alt.trim() === '' ? url : `${alt} (${url})`)
    )
    .replace(
      /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
      (_match: string, label: string, url: string) => (label === url ? url : `${label} (${url})`)
    )
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
}
