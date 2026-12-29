import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import type { PluggableList } from 'unified'
import { useFindHighlight, useSegmentRanges } from '@/components/chat/find-highlight'
import { HighlightedText } from '@/components/chat/highlighted-text'
import { useMarkdownSelection } from '@/components/chat/markdown-selection'
import { ExternalLink } from '@/components/external-link'
import { Button } from '@clara/ui/components/button'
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
 * `pre` receives the rendered `<code>` element. Read the language class and raw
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

function CodeBlock({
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
    <div
      {...data}
      className="markdown-code-block group relative my-3 overflow-hidden rounded-lg border"
    >
      <div className="markdown-code-block-header flex items-center justify-between border-b px-3 py-1.5 max-md:py-0">
        <span className="markdown-code-label font-mono text-[10px] uppercase tracking-wider">
          {language || 'text'}
        </span>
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
      </div>
      <pre className="max-h-96 overflow-auto whitespace-pre p-3 text-xs leading-relaxed">
        <code>
          <HighlightedText text={code} ranges={ranges} segmentID={segmentID} />
        </code>
      </pre>
    </div>
  )
}

const components: Components = {
  p: ({ node, ...props }) => <p {...props} {...blockData(node)} />,
  h1: ({ node, ...props }) => <h1 {...props} {...blockData(node)} />,
  h2: ({ node, ...props }) => <h2 {...props} {...blockData(node)} />,
  h3: ({ node, ...props }) => <h3 {...props} {...blockData(node)} />,
  h4: ({ node, ...props }) => <h4 {...props} {...blockData(node)} />,
  h5: ({ node, ...props }) => <h5 {...props} {...blockData(node)} />,
  h6: ({ node, ...props }) => <h6 {...props} {...blockData(node)} />,
  ul: ({ node, ...props }) => <ul {...props} {...blockData(node)} />,
  ol: ({ node, ...props }) => <ol {...props} {...blockData(node)} />,
  blockquote: ({ node, ...props }) => <blockquote {...props} {...blockData(node)} />,
  table: ({ node, ...props }) => (
    <div className="markdown-table" {...blockData(node)}>
      <table {...props} />
    </div>
  ),
  hr: ({ node, ...props }) => <hr {...props} {...blockData(node)} />,
  pre: ({ node, children }) => {
    const { code, language } = readCodeElement(children)
    return (
      <CodeBlock
        code={code}
        language={language}
        data={blockData(node)}
        segmentID={findSegmentID(node)}
      />
    )
  },
  code: ({ className: codeClassName, children: codeChildren }) => {
    // Block code: keep the parsed language class so `pre` can read it.
    // The element itself is replaced by CodeBlock.
    if (codeClassName?.startsWith('language-')) {
      return <code className={codeClassName}>{codeChildren}</code>
    }
    return (
      <code className="markdown-inline-code rounded px-1 py-0.5 font-mono text-[0.85em]">
        {codeChildren}
      </code>
    )
  },
  a: ({ href, children }) => (
    <ExternalLink href={href} className="underline underline-offset-2">
      {children}
    </ExternalLink>
  ),
}

export function Markdown({
  children,
  className,
  partIndex = 0,
  breaks = false,
  segmentPrefix,
  speech,
}: {
  children: string
  className?: string
  /** Index of this text part in the assistant message, used by the inspector. */
  partIndex?: number
  /** Treat single newlines as hard breaks, matching typed user prompts. */
  breaks?: boolean
  /** Find segment prefix for projected block ranges. */
  segmentPrefix?: string
  /** Active speech plan for this message part, enabling word spans. */
  speech?: { plan: SpeechPlan; contentIndex: number }
}) {
  const selection = useMarkdownSelection()
  const find = useFindHighlight()
  const rootRef = useRef<HTMLDivElement>(null)
  const speechPlan = speech?.plan
  const speechBlocks =
    speechPlan && speech ? speechBlocksForPart(speechPlan, speech.contentIndex) : undefined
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
    <div
      ref={rootRef}
      className={cn('markdown text-sm', selection?.active && 'markdown-selecting', className)}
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
    </div>
  )
}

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
