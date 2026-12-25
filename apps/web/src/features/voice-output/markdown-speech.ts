import {
  flattenNode,
  isElementNode,
  isTextNode,
  separatorFor,
  tagOf,
  type HastNode,
} from '@/features/chat/markdown-find'
import type { SpeechBlockPlan, SpeechToken } from './speech-plan'

type ElementNode = HastNode & { type: 'element'; tagName: string }
type TextNode = HastNode & { type: 'text'; value: string }
type Cursor = { offset: number }

type SpeechRange = {
  id: string
  start: number
  end: number
  speechStart: number
  speechEnd: number
}

export type SpeechWordHighlightOptions = {
  blocks: readonly SpeechBlockPlan[]
}

function toSpeechRange(token: SpeechToken): SpeechRange {
  return {
    id: token.id,
    start: token.renderedStart,
    end: token.renderedEnd,
    speechStart: token.speechStart,
    speechEnd: token.speechEnd,
  }
}

function speechSpan(range: SpeechRange, value: string): HastNode {
  return {
    type: 'element',
    tagName: 'span',
    properties: {
      'data-speech-token': range.id,
      'data-speech-start': String(range.speechStart),
      'data-speech-end': String(range.speechEnd),
    },
    children: [{ type: 'text', value }],
  }
}

function wrapTextNode(
  node: TextNode,
  start: number,
  end: number,
  ranges: readonly SpeechRange[]
): HastNode[] {
  const overlaps = ranges.filter((range) => range.start < end && range.end > start)
  if (overlaps.length === 0) return [node]

  const result: HastNode[] = []
  const value = node.value
  let local = 0
  for (const range of overlaps) {
    const localStart = Math.max(0, range.start - start)
    const localEnd = Math.min(value.length, range.end - start)
    if (localStart > local) {
      result.push({ type: 'text', value: value.slice(local, localStart) })
    }
    if (localEnd > localStart) {
      result.push(speechSpan(range, value.slice(localStart, localEnd)))
    }
    local = Math.max(local, localEnd)
  }
  if (local < value.length) {
    result.push({ type: 'text', value: value.slice(local) })
  }
  return result
}

function transformNode(node: HastNode, cursor: Cursor, ranges: readonly SpeechRange[]): HastNode[] {
  if (isTextNode(node)) {
    const start = cursor.offset
    const end = start + node.value.length
    cursor.offset = end
    return wrapTextNode(node, start, end, ranges)
  }
  if (!isElementNode(node)) return [node]
  if (node.tagName === 'br') {
    cursor.offset += 1
    return [node]
  }
  if (node.tagName === 'img' || node.tagName === 'hr') return [node]
  if (node.tagName === 'pre') {
    cursor.offset += flattenNode(node).length
    return [node]
  }

  const children = node.children ?? []
  const parts = children
    .map((child) => ({ child, text: flattenNode(child) }))
    .filter((part) => part.text.length > 0)
  const separator = separatorFor(
    node.tagName,
    parts.map((part) => tagOf(part.child))
  )

  const nextChildren: HastNode[] = []
  let seen = 0
  for (const child of children) {
    if (flattenNode(child).length === 0) {
      nextChildren.push(child)
      continue
    }
    if (seen > 0) cursor.offset += separator.length
    nextChildren.push(...transformNode(child, cursor, ranges))
    seen += 1
  }
  return [{ ...node, children: nextChildren }]
}

/**
 * Rehype plugin that wraps each speech token in a span carrying its speech
 * offsets, so the highlight driver can dim and restore words without a
 * Markdown re-render. Code blocks are skipped; their placeholders have no
 * tokens.
 */
export function rehypeSpeechWords(options: SpeechWordHighlightOptions): (tree: HastNode) => void {
  const blocks = new Map(options.blocks.map((block) => [block.blockIndex, block]))
  return (tree) => {
    if (!tree.children) return
    let blockIndex = 0
    tree.children = tree.children.map((child) => {
      if (!isElementNode(child)) return child
      const index = blockIndex
      blockIndex += 1
      const block = blocks.get(index)
      if (!block || block.tokens.length === 0 || child.tagName === 'pre') return child

      const ranges: SpeechRange[] = block.tokens.map(toSpeechRange)
      const element = child as ElementNode
      const cursor: Cursor = { offset: 0 }
      return transformNode(element, cursor, ranges)[0] ?? child
    })
  }
}
