import { isValidElement, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import type { PluggableList } from 'unified'
import { useFindHighlight, useSegmentRanges } from '@/components/chat/find-highlight'
import { HighlightedText } from '@/components/chat/highlighted-text'
import { useMarkdownSelection } from '@/components/chat/markdown-selection'
import { ExternalLink } from '@/components/external-link'
import { Button } from '@clara/ui/components/button'
import { Separator } from '@clara/ui/components/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@clara/ui/components/table'
import {
  Blockquote,
  CodeBlock,
  Del,
  Em,
  Heading,
  InlineCode,
  List,
  ListItem,
  Mark,
  Strong,
  Text,
  type TypographyVariant,
} from '@clara/ui/components/typography'
import { headingLevel } from '@/features/chat/markdown-blocks'
import { rehypeFindHighlight } from '@/features/chat/markdown-find'
import { rangeLookupFor } from '@/features/chat/transcript-search'
import { rehypeSpeechWords } from '@/features/voice-output/markdown-speech'
import { registerSpeechHighlightRoot } from '@/features/voice-output/speech-highlight-dom'
import { speechBlocksForPart, type SpeechPlan } from '@/features/voice-output/speech-plan'
import { cn } from '@clara/ui/lib/utils'
import { CheckIcon, CopyIcon } from '@phosphor-icons/react'

type HastNode = {
  tagName?: string
  properties?: Record<string, unknown>
  position?: {
    start?: { offset?: number | null; line?: number }
    end?: { offset?: number | null; line?: number }
  }
}

function findSegmentID(node: HastNode | undefined): string | undefined {
  const value = node?.properties?.['data-find-segment']
  return typeof value === 'string' ? value : undefined
}

/** Source offsets travel with the rendered block so selection never touches text. */
function blockData(node: HastNode | undefined): Record<string, string | number> {
  const start = node?.position?.start?.offset
  const end = node?.position?.end?.offset
  if (typeof start !== 'number' || typeof end !== 'number') return {}

  const tag = node?.tagName ?? ''
  const level = headingLevel(tag)
  return {
    'data-md-start': start,
    'data-md-end': end,
    'data-md-tag': tag,
    ...(level ? { 'data-md-level': level } : {}),
  }
}

type CodeElementProps = { className?: string; children?: ReactNode }

/**
 * `pre` receives the rendered code element. Read the language class and raw
 * text from it so every fenced or indented block can render through CodeBlock,
 * tagged or not.
 */
function readCodeElement(children: ReactNode): { code: string; language?: string } {
  const child = Array.isArray(children) ? children[0] : children
  if (!isValidElement<CodeElementProps>(child)) return { code: '' }

  const language = /language-([^\s]+)/.exec(child.props.className ?? '')?.[1]
  return {
    code: String(child.props.children ?? '').replace(/\n$/, ''),
    language,
  }
}

function MarkdownCodeBlock({
  code,
  language,
  data,
  segmentID,
}: {
  code: string
  language?: string
  data?: Record<string, string | number>
  segmentID?: string
}) {
  const [copied, setCopied] = useState(false)
  const ranges = useSegmentRanges(segmentID ?? '')

  const copy = async () => {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <CodeBlock
      {...data}
      label={language || 'text'}
      className="markdown-code-block group relative my-3"
      preClassName="max-h-96 overflow-auto"
      actions={
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6 opacity-0 transition-opacity group-hover:opacity-100 max-md:size-11 max-md:opacity-100"
          onClick={copy}
        >
          {copied ? (
            <CheckIcon className="size-3 max-md:size-5" />
          ) : (
            <CopyIcon className="size-3 max-md:size-5" />
          )}
          <span className="sr-only">Copy code</span>
        </Button>
      }
    >
      <HighlightedText text={code} ranges={ranges} segmentID={segmentID} />
    </CodeBlock>
  )
}

const components: Components = {
  p: ({ node, ...props }) => <Text as="p" variant="inherit" {...props} {...blockData(node)} />,
  h1: ({ node, ...props }) => <Heading level={1} {...props} {...blockData(node)} />,
  h2: ({ node, ...props }) => <Heading level={2} {...props} {...blockData(node)} />,
  h3: ({ node, ...props }) => <Heading level={3} {...props} {...blockData(node)} />,
  h4: ({ node, ...props }) => <Heading level={4} {...props} {...blockData(node)} />,
  h5: ({ node, ...props }) => <Heading level={5} {...props} {...blockData(node)} />,
  h6: ({ node, ...props }) => <Heading level={6} {...props} {...blockData(node)} />,
  ul: ({ node, ...props }) => <List {...props} {...blockData(node)} />,
  ol: ({ node, ...props }) => <List ordered {...props} {...blockData(node)} />,
  li: ({ node, ...props }) => <ListItem {...props} {...blockData(node)} />,
  blockquote: ({ node, ...props }) => <Blockquote {...props} {...blockData(node)} />,
  table: ({ node, ...props }) => (
    <TableContainer className="markdown-table" {...blockData(node)}>
      <Table {...props} />
    </TableContainer>
  ),
  thead: ({ node: _node, ...props }) => <TableHeader {...props} />,
  tbody: ({ node: _node, ...props }) => <TableBody {...props} />,
  tr: ({ node: _node, ...props }) => <TableRow {...props} />,
  th: ({ node: _node, ...props }) => <TableHead {...props} />,
  td: ({ node: _node, ...props }) => <TableCell {...props} />,
  hr: ({ node, ...props }) => <Separator {...props} {...blockData(node)} />,
  pre: ({ node, children }) => {
    const { code, language } = readCodeElement(children)
    return (
      <MarkdownCodeBlock
        code={code}
        language={language}
        data={blockData(node)}
        segmentID={findSegmentID(node)}
      />
    )
  },
  code: ({ node: _node, className: codeClassName, children: codeChildren }) => {
    // Block code: keep the parsed language class so `pre` can read it.
    // The element itself is replaced by MarkdownCodeBlock.
    if (codeClassName?.startsWith('language-')) {
      return <InlineCode className={codeClassName}>{codeChildren}</InlineCode>
    }
    return (
      <InlineCode className={cn('markdown-inline-code', codeClassName)}>{codeChildren}</InlineCode>
    )
  },
  a: ({ node: _node, href, children }) => (
    <ExternalLink href={href} className="underline underline-offset-2">
      {children}
    </ExternalLink>
  ),
  strong: ({ node: _node, ...props }) => <Strong {...props} />,
  em: ({ node: _node, ...props }) => <Em {...props} />,
  mark: ({ node: _node, ...props }) => <Mark {...props} />,
  del: ({ node: _node, ...props }) => <Del {...props} />,
}

/**
 * Memoized on its props, all of them values. Parsing Markdown is the costly
 * part of a row, so a finished text part is not parsed again while a later
 * part of the same reply streams.
 */
export const Markdown = memo(function Markdown({
  children,
  className,
  variant = 'body',
  partIndex = 0,
  breaks = false,
  segmentPrefix,
  speechPlan,
  contentIndex = 0,
}: {
  children: string
  className?: string
  variant?: TypographyVariant
  /** Index of this text part in the assistant message, used by the inspector. */
  partIndex?: number
  /** Treat single newlines as hard breaks, matching typed user prompts. */
  breaks?: boolean
  /** Find segment prefix for projected block ranges. */
  segmentPrefix?: string
  /** Active speech plan for the message, enabling word spans. */
  speechPlan?: SpeechPlan
  /** Index of this part in the message content, used with the speech plan. */
  contentIndex?: number
}) {
  const selection = useMarkdownSelection()
  const find = useFindHighlight()
  const rootRef = useRef<HTMLElement | null>(null)
  const speechBlocks = useMemo(
    () => (speechPlan ? speechBlocksForPart(speechPlan, contentIndex) : undefined),
    [contentIndex, speechPlan]
  )
  const hasSpeech = speechBlocks !== undefined && speechBlocks.length > 0

  useEffect(() => {
    if (!selection?.active) return
    return selection.register(partIndex, children, rootRef.current)
  }, [children, partIndex, selection])

  // Re-register after every render while speaking: a find/search re-render can
  // replace token spans, and registration re-applies the current word state.
  useEffect(() => {
    const root = rootRef.current
    if (!root || !speechPlan || !hasSpeech) return
    return registerSpeechHighlightRoot(speechPlan.messageId, root)
  })

  const rehypePlugins: PluggableList = []
  if (find && segmentPrefix) {
    rehypePlugins.push([
      rehypeFindHighlight,
      {
        segmentPrefix,
        ranges: rangeLookupFor(find.ranges),
        currentMatchID: find.currentMatchID,
      },
    ])
  }
  if (speechBlocks && hasSpeech) {
    rehypePlugins.push([rehypeSpeechWords, { blocks: speechBlocks }])
  }

  return (
    <Text
      as="div"
      variant={variant}
      ref={(node) => {
        rootRef.current = node
      }}
      className={cn('markdown', selection?.active && 'markdown-selecting', className)}
      onPointerMove={selection?.active ? (event) => selection.move(partIndex, event) : undefined}
      onPointerLeave={selection?.active ? () => selection.leave(partIndex) : undefined}
      onClickCapture={
        selection?.active
          ? (event) => {
              const target = event.target
              if (!(target instanceof Element)) return
              if (!target.closest('a, button')) return
              event.preventDefault()
              event.stopPropagation()
              selection.select(partIndex, event)
            }
          : undefined
      }
      onClick={selection?.active ? (event) => selection.select(partIndex, event) : undefined}
      onKeyDown={selection?.active ? (event) => selection.key(partIndex, event) : undefined}
    >
      <ReactMarkdown
        remarkPlugins={breaks ? [remarkGfm, remarkBreaks] : [remarkGfm]}
        rehypePlugins={rehypePlugins.length > 0 ? rehypePlugins : undefined}
        components={components}
      >
        {children}
      </ReactMarkdown>
    </Text>
  )
})

const INLINE_ELEMENTS = ['strong', 'em', 'del', 'code']

/**
 * One line of Markdown as inline text, for a collapsed message summary. Emphasis
 * and code keep their style; block markers drop away and links become plain text,
 * since the summary sits over the control that opens the message.
 */
export function InlineMarkdown({ children }: { children: string }) {
  return (
    <span className="markdown markdown-inline">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        allowedElements={INLINE_ELEMENTS}
        unwrapDisallowed
        components={components}
      >
        {children}
      </ReactMarkdown>
    </span>
  )
}
