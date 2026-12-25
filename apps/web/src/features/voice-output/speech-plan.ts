import {
  flattenNode,
  isElementNode,
  isTextNode,
  parseMarkdown,
  separatorFor,
  tagOf,
  type HastNode,
} from '@/features/chat/markdown-find'

const BLOCK_SEPARATOR = '\n\n'

export type SpeechToken = {
  /** Stable id for the rendered token; its speech start offset is unique. */
  id: string
  /** Offsets in the submitted speech text, in Unicode code points. */
  speechStart: number
  speechEnd: number
  /** Offsets in the block's flattened rendered text, in JavaScript string units. */
  renderedStart: number
  renderedEnd: number
}

export type SpeechBlockPlan = {
  blockIndex: number
  tokens: readonly SpeechToken[]
}

type SpeechPartPlan = {
  contentIndex: number
  blocks: readonly SpeechBlockPlan[]
}

export type SpeechPlan = {
  messageId: string
  /** Rendered prose sent to the speech service, with code blocks replaced. */
  text: string
  parts: readonly SpeechPartPlan[]
}

export type SpeechTextPart = {
  /** Index of this text part in the assistant message's content array. */
  contentIndex: number
  text: string
}

type ProsePiece = {
  kind: 'prose'
  text: string
  renderedStart: number
  renderedEnd: number
}

type PlaceholderPiece = {
  kind: 'placeholder'
  text: string
}

type BlockPiece = ProsePiece | PlaceholderPiece

const CODE_LANGUAGE_LABELS: Record<string, string> = {
  ts: 'TypeScript code here.',
  typescript: 'TypeScript code here.',
  tsx: 'TypeScript code here.',
  js: 'JavaScript code here.',
  javascript: 'JavaScript code here.',
  jsx: 'JavaScript code here.',
  mjs: 'JavaScript code here.',
  cjs: 'JavaScript code here.',
  py: 'Python code here.',
  python: 'Python code here.',
  c: 'C code here.',
  h: 'C code here.',
  cpp: 'C plus plus code here.',
  'c++': 'C plus plus code here.',
  cc: 'C plus plus code here.',
  cxx: 'C plus plus code here.',
  hpp: 'C plus plus code here.',
  hxx: 'C plus plus code here.',
  cs: 'C sharp code here.',
  csharp: 'C sharp code here.',
  'c#': 'C sharp code here.',
  rs: 'Rust code here.',
  rust: 'Rust code here.',
  go: 'Go code here.',
  golang: 'Go code here.',
  sh: 'Shell script here.',
  bash: 'Shell script here.',
  zsh: 'Shell script here.',
  shell: 'Shell script here.',
  console: 'Shell script here.',
  ps1: 'PowerShell code here.',
  powershell: 'PowerShell code here.',
  html: 'HTML code here.',
  htm: 'HTML code here.',
  css: 'CSS code here.',
  scss: 'CSS code here.',
  sass: 'CSS code here.',
  less: 'CSS code here.',
  json: 'JSON code here.',
  jsonc: 'JSON code here.',
  yaml: 'YAML code here.',
  yml: 'YAML code here.',
  toml: 'TOML code here.',
  xml: 'XML code here.',
  svg: 'XML code here.',
  sql: 'SQL code here.',
  md: 'Markdown code here.',
  markdown: 'Markdown code here.',
  java: 'Java code here.',
  kt: 'Kotlin code here.',
  kotlin: 'Kotlin code here.',
  rb: 'Ruby code here.',
  ruby: 'Ruby code here.',
  php: 'PHP code here.',
  swift: 'Swift code here.',
  dart: 'Dart code here.',
  lua: 'Lua code here.',
  r: 'R code here.',
  scala: 'Scala code here.',
  diff: 'Diff code here.',
  patch: 'Diff code here.',
  text: 'Text block here.',
  txt: 'Text block here.',
  plaintext: 'Text block here.',
  dockerfile: 'Dockerfile code here.',
  docker: 'Dockerfile code here.',
}

/** What the voice says in place of a code block that is not read aloud. */
export function codeBlockPlaceholder(language?: string | null): string {
  const raw = (language ?? '').trim().toLowerCase().replace(/^\./, '')
  if (!raw) return 'Code block here.'
  const mapped = CODE_LANGUAGE_LABELS[raw]
  if (mapped) return mapped
  const label = raw.replace(/[^a-z0-9+#.-]+/g, ' ').trim()
  return label ? `${label} code here.` : 'Code block here.'
}

function codeLanguage(node: HastNode): string | undefined {
  if (!isElementNode(node)) return undefined
  const value = node.properties?.className
  const classes = Array.isArray(value)
    ? value.filter((name): name is string => typeof name === 'string')
    : typeof value === 'string'
      ? value.split(/\s+/)
      : []
  const languageClass = classes.find((name) => name.startsWith('language-'))
  return languageClass?.slice('language-'.length)
}

function findCodeElement(node: HastNode): HastNode | undefined {
  if (!isElementNode(node)) return undefined
  if (node.tagName === 'code') return node
  for (const child of node.children ?? []) {
    const found = findCodeElement(child)
    if (found) return found
  }
  return undefined
}

function preLanguage(node: HastNode): string | undefined {
  return codeLanguage(findCodeElement(node) ?? node)
}

function collectBlockPieces(block: HastNode): BlockPiece[] {
  const pieces: BlockPiece[] = []
  let renderedCursor = 0

  const pushProse = (text: string): void => {
    if (!text) return
    const renderedStart = renderedCursor
    renderedCursor += text.length
    const previous = pieces[pieces.length - 1]
    if (previous?.kind === 'prose' && previous.renderedEnd === renderedStart) {
      pieces[pieces.length - 1] = {
        kind: 'prose',
        text: previous.text + text,
        renderedStart: previous.renderedStart,
        renderedEnd: renderedCursor,
      }
      return
    }
    pieces.push({ kind: 'prose', text, renderedStart, renderedEnd: renderedCursor })
  }

  const walk = (node: HastNode): void => {
    if (isTextNode(node)) {
      // remark-rehype inserts unpositioned whitespace text nodes between blocks.
      const value = node.position === undefined && node.value.trim().length === 0 ? '' : node.value
      pushProse(value)
      return
    }
    if (!isElementNode(node)) return
    switch (node.tagName) {
      case 'br':
        pushProse('\n')
        return
      case 'img':
      case 'hr':
        return
      case 'pre': {
        // The rendered block still counts the code text toward flattened offsets.
        renderedCursor += flattenNode(node).length
        pieces.push({ kind: 'placeholder', text: codeBlockPlaceholder(preLanguage(node)) })
        return
      }
      default: {
        const children = node.children ?? []
        const parts = children
          .map((child) => ({ child, text: flattenNode(child) }))
          .filter((part) => part.text.length > 0)
        const separator = separatorFor(
          node.tagName,
          parts.map((part) => tagOf(part.child))
        )
        let seen = 0
        for (const child of children) {
          if (flattenNode(child).length === 0) continue
          if (seen > 0 && separator) pushProse(separator)
          walk(child)
          seen += 1
        }
      }
    }
  }

  walk(block)
  return pieces
}

/** Code-point length, matching the server's Python string offsets. */
function codePointLength(text: string): number {
  return Array.from(text).length
}

function codePointOffsetAt(text: string, index: number): number {
  return codePointLength(text.slice(0, index))
}

/**
 * Turn rendered Markdown blocks into the text sent to the speech service and
 * the token ranges that map its word offsets back to those blocks. Code blocks
 * become short spoken placeholders and have no rendered token ranges.
 */
export function buildSpeechPlan(
  messageId: string,
  textParts: readonly SpeechTextPart[]
): SpeechPlan {
  let text = ''
  let speechCursor = 0
  const parts: SpeechPartPlan[] = []

  for (const part of textParts) {
    if (!part.text.trim()) continue
    const root = parseMarkdown(part.text, false)
    const blocks: SpeechBlockPlan[] = []
    let blockIndex = 0

    for (const node of root.children ?? []) {
      if (!isElementNode(node)) continue
      const index = blockIndex
      blockIndex += 1

      const pieces = collectBlockPieces(node)
      const blockText = pieces.map((piece) => piece.text).join('')
      if (blockText.length === 0) continue

      if (text.length > 0) {
        text += BLOCK_SEPARATOR
        speechCursor += BLOCK_SEPARATOR.length
      }

      const tokens: SpeechToken[] = []
      for (const piece of pieces) {
        if (piece.kind === 'placeholder') {
          text += piece.text
          speechCursor += codePointLength(piece.text)
          continue
        }

        const pieceSpeechStart = speechCursor
        const pattern = /\S+/g
        let match: RegExpExecArray | null
        while ((match = pattern.exec(piece.text)) !== null) {
          const word = match[0]
          const speechStart = pieceSpeechStart + codePointOffsetAt(piece.text, match.index)
          const speechEnd =
            pieceSpeechStart + codePointOffsetAt(piece.text, match.index + word.length)
          tokens.push({
            id: String(speechStart),
            speechStart,
            speechEnd,
            renderedStart: piece.renderedStart + match.index,
            renderedEnd: piece.renderedStart + match.index + word.length,
          })
        }
        text += piece.text
        speechCursor += codePointLength(piece.text)
      }

      if (tokens.length > 0) blocks.push({ blockIndex: index, tokens })
    }

    if (blocks.length > 0) parts.push({ contentIndex: part.contentIndex, blocks })
  }

  return { messageId, text, parts }
}

export function speechBlocksForPart(
  plan: SpeechPlan,
  contentIndex: number
): readonly SpeechBlockPlan[] | undefined {
  return plan.parts.find((part) => part.contentIndex === contentIndex)?.blocks
}
