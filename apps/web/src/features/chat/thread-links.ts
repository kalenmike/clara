import type {
  ClaraJsonValue,
  ClaraThreadMessage,
  ClaraThreadMessageAssistantTool,
} from '@clara/api-contract'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'

const MAX_LINKS = 100

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkRehype)

type HastNode = {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

/** One external link the thread exposed, with its latest sighting. */
export type ThreadLink = {
  url: string
  /** The link's text when it said more than the URL itself. */
  label?: string
  /** When the thread last showed the link. */
  time: number
}

export type ThreadLinks = {
  links: ThreadLink[]
  truncated: boolean
}

/**
 * External links shown in the thread: Markdown and bare links in prose, direct
 * URL arguments passed to tools, and link-shaped tool results. Local files and
 * other schemes stay out, so nothing here duplicates an artifact.
 */
export function collectThreadLinks(messages: readonly ClaraThreadMessage[]): ThreadLinks {
  const byURL = new Map<string, ThreadLink>()

  const add = (rawURL: string, rawLabel: string | undefined, time: number) => {
    const url = httpURL(rawURL)
    if (!url) return
    const label = meaningfulLabel(rawLabel, url) ?? byURL.get(url)?.label
    byURL.delete(url)
    byURL.set(url, { url, ...(label ? { label } : {}), time })
  }

  for (const message of messages) {
    const time = message.time.created
    if (message.type === 'user' || message.type === 'synthetic') {
      for (const link of markdownLinks(message.text)) add(link.url, link.label, time)
      continue
    }
    if (message.type !== 'assistant') continue
    for (const part of message.content) {
      if (part.type === 'text') {
        for (const link of markdownLinks(part.text)) add(link.url, link.label, time)
        continue
      }
      if (part.type !== 'tool') continue
      const toolTime = part.time.completed ?? part.time.ran ?? part.time.created ?? time
      for (const url of toolInputLinks(part)) add(url, undefined, toolTime)
      for (const link of toolContentLinks(part)) add(link.url, link.label, toolTime)
    }
  }

  const all = [...byURL.values()].reverse()
  const links = all.slice(0, MAX_LINKS)
  return { links, truncated: all.length > links.length }
}

/** Only web links belong here; local files, data URLs, and mail live elsewhere. */
function httpURL(value: string): string | undefined {
  const trimmed = value.trim()
  if (!/^https?:\/\//i.test(trimmed)) return undefined
  try {
    const url = new URL(trimmed)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

/** A bare URL is not a label worth showing beside the URL itself. */
function meaningfulLabel(label: string | undefined, url: string): string | undefined {
  const compact = label?.replace(/\s+/g, ' ').trim()
  if (!compact) return undefined
  const bare = (value: string) =>
    value
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/\/$/, '')
  return bare(compact).toLowerCase() === bare(url).toLowerCase() ? undefined : compact
}

function markdownLinks(text: string): { url: string; label?: string }[] {
  if (!text.trim()) return []
  const tree = markdown.runSync(markdown.parse(text)) as unknown as HastNode
  const links: { url: string; label?: string }[] = []
  visit(tree, (node) => {
    if (node.type !== 'element' || node.tagName !== 'a') return
    const href = node.properties?.href
    if (typeof href === 'string') links.push({ url: href, label: textOf(node) })
  })
  return links
}

function visit(node: HastNode, onNode: (node: HastNode) => void): void {
  onNode(node)
  for (const child of node.children ?? []) visit(child, onNode)
}

function textOf(node: HastNode): string | undefined {
  if (node.type === 'text') return node.value
  if (node.type === 'element' && node.tagName === 'img') {
    const alt = node.properties?.alt
    return typeof alt === 'string' ? alt : ''
  }
  const text = (node.children ?? []).map(textOf).join('')
  return text.length > 0 ? text : undefined
}

function toolContentLinks(
  tool: ClaraThreadMessageAssistantTool
): { url: string; label?: string }[] {
  if (tool.state.status !== 'completed' && tool.state.status !== 'error') return []
  const links: { url: string; label?: string }[] = []
  for (const item of tool.state.content ?? []) {
    if (item.type !== 'file') continue
    links.push({ url: item.uri, label: item.name ?? undefined })
  }
  return links
}

/** A tool argument that is wholly a URL, such as a fetch target. */
function toolInputLinks(tool: ClaraThreadMessageAssistantTool): string[] {
  if (tool.state.status === 'streaming') return []
  return Object.values(tool.state.input).filter(
    (value: ClaraJsonValue): value is string =>
      typeof value === 'string' && httpURL(value) !== undefined
  )
}
