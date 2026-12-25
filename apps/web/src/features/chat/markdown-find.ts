import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'

/** The minimal HAST shape shared with react-markdown's rehype pipeline. */
export type HastNode = {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
  position?: unknown
}

type ElementNode = HastNode & { type: 'element'; tagName: string }
type TextNode = HastNode & { type: 'text'; value: string }
type Cursor = { offset: number }

const BLOCK_SEPARATOR = '\n\n'
/** Projections are pure; keep a small recent set so paging does not re-parse the live page. */
const PROJECTION_CACHE_LIMIT = 128
const PROJECTION_CACHE_MAX_TEXT = 20_000
const projectionCache = new Map<string, MarkdownProjection>()
const NEWLINE_CONTAINERS = new Set(['ul', 'ol', 'table', 'blockquote', 'thead', 'tbody', 'tfoot'])
const BLOCK_TAGS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'hr',
  'div',
  'section',
])

export type MarkdownProjectionOptions = {
  /** Treat single newlines as hard breaks, as typed user prompts do. */
  breaks?: boolean
}

type MarkdownBlockProjection = {
  /** Index among the document's top-level blocks, including empty blocks. */
  index: number
  tag: string
  text: string
  code: boolean
}

export type MarkdownProjection = {
  /** All non-empty blocks joined with deterministic `\n\n` separators. */
  text: string
  blocks: MarkdownBlockProjection[]
}

export type FindHighlightRange = {
  id: string
  start: number
  end: number
  current?: boolean
}

export type FindRangeLookup = (segmentID: string) => readonly FindHighlightRange[] | undefined

export type FindHighlightOptions = {
  /** Base segment id; block `n` is `${segmentPrefix}:b${n}`. */
  segmentPrefix: string
  /** Match ranges for one projected block segment. */
  ranges: FindRangeLookup
  /** Match id that receives `data-find-current="true"`. */
  currentMatchID?: string | null
}

export type MarkdownCodeBlockSegment = {
  index: number
  segmentID: string
  text: string
}

export type MarkdownCodeBlockOptions = MarkdownProjectionOptions & {
  segmentPrefix: string
}

export function isElementNode(node: HastNode): node is ElementNode {
  return node.type === 'element' && typeof node.tagName === 'string'
}

export function isTextNode(node: HastNode): node is TextNode {
  return node.type === 'text' && typeof node.value === 'string'
}

export function tagOf(node: HastNode): string | undefined {
  return isElementNode(node) ? node.tagName : undefined
}

export function separatorFor(
  parentTag: string,
  childTags: readonly (string | undefined)[]
): string {
  if (parentTag === 'tr') return '\t'
  if (NEWLINE_CONTAINERS.has(parentTag)) return '\n'
  if (childTags.some((tag) => tag !== undefined && BLOCK_TAGS.has(tag))) return '\n'
  return ''
}

function flattenPre(node: ElementNode): string {
  const raw = (node.children ?? []).map(flattenNode).join('')
  // Markdown's CodeBlock strips one trailing newline before displaying code.
  return raw.endsWith('\n') ? raw.slice(0, -1) : raw
}

function flattenChildren(parentTag: string, children: readonly HastNode[]): string {
  const parts: { text: string; tag?: string }[] = []
  for (const child of children) {
    const text = flattenNode(child)
    if (text.length === 0) continue
    parts.push({ text, tag: tagOf(child) })
  }
  if (parts.length === 0) return ''
  if (parts.length === 1) return parts[0]!.text
  const separator = separatorFor(
    parentTag,
    parts.map((part) => part.tag)
  )
  return parts.map((part) => part.text).join(separator)
}

export function flattenNode(node: HastNode): string {
  if (isTextNode(node)) {
    // remark-rehype inserts unpositioned newline text nodes between blocks for
    // readable HTML. They are formatting, not rendered conversation text.
    if (node.position === undefined && node.value.trim().length === 0) return ''
    return node.value
  }
  if (!isElementNode(node)) return ''

  switch (node.tagName) {
    case 'br':
      return '\n'
    case 'img':
    case 'hr':
      return ''
    case 'pre':
      return flattenPre(node)
    default:
      return flattenChildren(node.tagName, node.children ?? [])
  }
}

function topLevelElements(root: HastNode): ElementNode[] {
  return (root.children ?? []).filter(isElementNode)
}

export function parseMarkdown(markdown: string, breaks: boolean): HastNode {
  const processor = unified().use(remarkParse).use(remarkGfm)
  if (breaks) processor.use(remarkBreaks)
  processor.use(remarkRehype)
  const mdast = processor.parse(markdown)
  return processor.runSync(mdast) as unknown as HastNode
}

/**
 * Parse markdown with the same remark plugins as the renderer and flatten
 * top-level blocks to the text a reader actually sees. Block indices line up
 * with the renderer's top-level elements, including empty ones like rules.
 */
export function projectMarkdown(
  markdown: string,
  options: MarkdownProjectionOptions = {}
): MarkdownProjection {
  const breaks = options.breaks ?? false
  const cacheable = markdown.length <= PROJECTION_CACHE_MAX_TEXT
  const cacheKey = cacheable ? `${breaks ? '1' : '0'}:${markdown}` : ''
  const cached = cacheable ? projectionCache.get(cacheKey) : undefined
  if (cached) return cached

  const root = parseMarkdown(markdown, breaks)
  const blocks = topLevelElements(root).map((node, index) => ({
    index,
    tag: node.tagName,
    text: flattenNode(node),
    code: node.tagName === 'pre',
  }))
  const text = blocks
    .map((block) => block.text)
    .filter((value) => value.length > 0)
    .join(BLOCK_SEPARATOR)
  const projection = { text, blocks }
  if (cacheable) {
    if (projectionCache.size >= PROJECTION_CACHE_LIMIT) {
      const oldest = projectionCache.keys().next().value
      if (oldest !== undefined) projectionCache.delete(oldest)
    }
    projectionCache.set(cacheKey, projection)
  }
  return projection
}

/** Stable segment id for a projected top-level markdown block. */
export function markdownBlockSegmentID(segmentPrefix: string, blockIndex: number): string {
  return `${segmentPrefix}:b${blockIndex}`
}

/** Code block projections with segment ids for Markdown's custom CodeBlock. */
export function markdownCodeBlockSegments(
  markdown: string,
  options: MarkdownCodeBlockOptions
): MarkdownCodeBlockSegment[] {
  return projectMarkdown(markdown, options)
    .blocks.filter((block) => block.code)
    .map((block) => ({
      index: block.index,
      segmentID: markdownBlockSegmentID(options.segmentPrefix, block.index),
      text: block.text,
    }))
}

/** Ranges for one segment id, returning an empty list when absent. */
export function segmentRanges(
  lookup: FindRangeLookup,
  segmentID: string
): readonly FindHighlightRange[] {
  return lookup(segmentID) ?? []
}

/** Ranges for a projected markdown block. */
export function markdownBlockRanges(
  lookup: FindRangeLookup,
  segmentPrefix: string,
  blockIndex: number
): readonly FindHighlightRange[] {
  return segmentRanges(lookup, markdownBlockSegmentID(segmentPrefix, blockIndex))
}

type ResolvedRange = {
  id: string
  start: number
  end: number
  current: boolean
  segmentID: string
}

function resolveRanges(
  raw: readonly FindHighlightRange[],
  segmentID: string,
  textLength: number,
  currentMatchID?: string | null
): ResolvedRange[] {
  const sorted = raw
    .map((range) => ({
      ...range,
      start: Math.trunc(range.start),
      end: Math.trunc(range.end),
    }))
    .filter(
      (range) =>
        Number.isFinite(range.start) &&
        Number.isFinite(range.end) &&
        range.start < textLength &&
        range.end > 0
    )
    .map((range) => ({
      ...range,
      start: Math.max(0, range.start),
      end: Math.min(textLength, range.end),
    }))
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)

  const resolved: ResolvedRange[] = []
  let cursor = 0
  for (const range of sorted) {
    const start = Math.max(range.start, cursor)
    if (start >= range.end) continue
    resolved.push({
      id: range.id,
      start,
      end: range.end,
      current: range.current ?? Boolean(currentMatchID && range.id === currentMatchID),
      segmentID,
    })
    cursor = range.end
  }
  return resolved
}

function markNode(range: ResolvedRange, value: string): HastNode {
  return {
    type: 'element',
    tagName: 'mark',
    properties: {
      'data-find-match': range.id,
      'data-find-segment': range.segmentID,
      'data-find-current': range.current ? 'true' : 'false',
    },
    children: [{ type: 'text', value }],
  }
}

function highlightTextNode(
  node: TextNode,
  start: number,
  end: number,
  ranges: readonly ResolvedRange[]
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
      result.push(markNode(range, value.slice(localStart, localEnd)))
    }
    local = Math.max(local, localEnd)
  }
  if (local < value.length) {
    result.push({ type: 'text', value: value.slice(local) })
  }
  return result
}

function transformNode(
  node: HastNode,
  cursor: Cursor,
  ranges: readonly ResolvedRange[]
): HastNode[] {
  if (isTextNode(node)) {
    const start = cursor.offset
    const end = start + node.value.length
    cursor.offset = end
    return highlightTextNode(node, start, end, ranges)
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

function highlightRoot(root: HastNode, options: FindHighlightOptions): void {
  if (!root.children) return
  let blockIndex = 0
  root.children = root.children.map((child) => {
    if (!isElementNode(child)) return child
    const index = blockIndex
    blockIndex += 1
    const segmentID = markdownBlockSegmentID(options.segmentPrefix, index)

    if (child.tagName === 'pre') {
      return {
        ...child,
        properties: { ...(child.properties ?? {}), 'data-find-segment': segmentID },
      }
    }

    const ranges = resolveRanges(
      options.ranges(segmentID) ?? [],
      segmentID,
      flattenNode(child).length,
      options.currentMatchID
    )
    if (ranges.length === 0) return child
    const cursor: Cursor = { offset: 0 }
    return transformNode(child, cursor, ranges)[0] ?? child
  })
}

/**
 * Rehype plugin that wraps matching text nodes in `<mark data-find-*>`
 * without touching the DOM. Code blocks are skipped and tagged with their
 * segment id so the custom CodeBlock can highlight code itself.
 */
export function rehypeFindHighlight(options: FindHighlightOptions): (tree: HastNode) => void {
  return (tree) => {
    highlightRoot(tree, options)
  }
}
