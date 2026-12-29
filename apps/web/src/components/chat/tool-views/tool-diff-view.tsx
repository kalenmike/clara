import { useMemo, useState } from 'react'

import { useSegmentRanges } from '@/components/chat/find-highlight'
import { HighlightedText } from '@/components/chat/highlighted-text'
import type { CodeToken } from '@/components/code/code-highlight'
import { useCodeTokens } from '@/components/code/use-code-tokens'
import type { ToolDiff, ToolDiffLine } from '@/features/chat/tool-diff'
import { formatCount } from '@/lib/format'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'

/** Each line is several elements, so a long diff starts with its first part. */
const INITIAL_LINES = 300

const LINE_CLASSES: Record<ToolDiffLine['kind'], string> = {
  context: '',
  added: 'bg-emerald-500/10',
  removed: 'bg-rose-500/10',
  gap: '',
}

const SIGNS: Record<ToolDiffLine['kind'], string> = {
  context: ' ',
  added: '+',
  removed: '-',
  gap: ' ',
}

/** A unified diff: a tool call's change, or with `fill` a page of its own. */
export function ToolDiffView({
  diff,
  filename,
  segmentID,
  fill = false,
  full = false,
  onExpandGap,
}: {
  diff: ToolDiff
  filename: string
  segmentID: string
  /** Take the parent's height and leave the line counts to it. */
  fill?: boolean
  /** Skip the first-part limit. */
  full?: boolean
  onExpandGap?: (id: number) => void
}) {
  const ranges = useSegmentRanges(segmentID)
  const tokens = useDiffTokens(diff, filename)
  const [showAll, setShowAll] = useState(false)

  if (diff.lines.length === 0) {
    return (
      <Text as="p" className="text-muted-foreground/60">
        No lines
      </Text>
    )
  }

  // Lines someone asked for do not count, or opening a gap would hide changes.
  const limit = INITIAL_LINES + diff.lines.filter((line) => line.revealed).length
  const firstHidden = diff.lines[limit]
  const matchHidden = firstHidden && ranges.some((range) => range.end > firstHidden.start)
  const lines = showAll || full || matchHidden ? diff.lines : diff.lines.slice(0, limit)
  const hidden = diff.lines.length - lines.length
  const numbered = diff.lines.some((line) => line.number !== undefined)

  return (
    <div className={fill ? 'flex min-h-0 flex-1 flex-col gap-1' : 'space-y-1'}>
      {!fill && (
        <Text as="div" variant="micro" font="mono">
          <span className="text-emerald-600 dark:text-emerald-400">
            +{formatCount(diff.additions)}
          </span>{' '}
          <span className="text-rose-600 dark:text-rose-400">−{formatCount(diff.deletions)}</span>
        </Text>
      )}
      <Text
        as="div"
        variant={fill ? 'caption' : 'inherit'}
        font="mono"
        className={cn(
          'overflow-auto leading-relaxed',
          fill ? 'min-h-0 flex-1' : 'thread-message-small max-h-72 rounded-popover bg-muted/50'
        )}
        {...(fill ? { tabIndex: 0, role: 'region', 'aria-label': `Changes in ${filename}` } : {})}
      >
        <div className="w-max min-w-full py-1">
          {lines.map((line, index) => {
            if (line.gap && onExpandGap) {
              return <GapRow key={index} gap={line.gap} onExpand={onExpandGap} />
            }
            if (line.kind === 'gap') {
              return (
                <div key={index} className="px-2 text-muted-foreground/60 select-none">
                  {line.text || '⋯'}
                </div>
              )
            }
            const end = line.start + line.text.length
            return (
              <div key={index} className={cn('flex', LINE_CLASSES[line.kind])}>
                {numbered && (
                  <span className="w-10 shrink-0 pr-1 text-right text-muted-foreground/60 select-none">
                    {line.number}
                  </span>
                )}
                <span className="w-5 shrink-0 text-center text-muted-foreground select-none">
                  {SIGNS[line.kind]}
                </span>
                <span className="pr-2 whitespace-pre text-foreground">
                  {line.text ? (
                    <HighlightedText
                      text={line.text}
                      ranges={ranges
                        .filter((range) => range.start < end && range.end > line.start)
                        .map((range) => ({
                          ...range,
                          start: range.start - line.start,
                          end: range.end - line.start,
                        }))}
                      segmentID={segmentID}
                      tokens={tokens[index]}
                    />
                  ) : (
                    ' '
                  )}
                </span>
              </div>
            )
          })}
        </div>
      </Text>
      {hidden > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className={cn('text-muted-foreground max-md:h-11', fill && 'shrink-0')}
          onClick={() => setShowAll(true)}
        >
          Show all {formatCount(diff.lines.length)} lines
        </Button>
      )}
    </div>
  )
}

function GapRow({
  gap,
  onExpand,
}: {
  gap: NonNullable<ToolDiffLine['gap']>
  onExpand: (id: number) => void
}) {
  const label =
    gap.count === undefined
      ? 'Show hidden lines'
      : `Show ${formatCount(gap.count)} hidden ${gap.count === 1 ? 'line' : 'lines'}`
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="flex h-auto w-full items-center justify-start rounded-none bg-muted/40 text-left font-normal text-muted-foreground outline-none select-none hover:state-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset max-md:min-h-11 max-md:items-center"
      onClick={(event) => {
        // The row goes away, so keep the keyboard in the diff.
        event.currentTarget.closest<HTMLElement>('[role=region]')?.focus({ preventScroll: true })
        onExpand(gap.id)
      }}
    >
      <span className="sticky left-0 flex">
        <span aria-hidden className="w-10 shrink-0 pr-1 text-right">
          ⋯
        </span>
        <span className="pl-5">{label}</span>
      </span>
    </Button>
  )
}

/**
 * Tokens per diff line. The old and new sides are parsed apart, since mixing
 * removed and added lines would not be valid code.
 */
function useDiffTokens(
  diff: ToolDiff,
  filename: string
): readonly (readonly CodeToken[] | undefined)[] {
  const before = useMemo(() => sideText(diff, 'added'), [diff])
  const after = useMemo(() => sideText(diff, 'removed'), [diff])
  const beforeTokens = useCodeTokens(before, { filename })
  const afterTokens = useCodeTokens(after, { filename })

  return useMemo(
    () => placeTokens(diff, tokensByLine(before, beforeTokens), tokensByLine(after, afterTokens)),
    [after, afterTokens, before, beforeTokens, diff]
  )
}

function placeTokens(diff: ToolDiff, before: CodeToken[][], after: CodeToken[][]) {
  const result: (CodeToken[] | undefined)[] = []
  let beforeLine = 0
  let afterLine = 0
  for (const line of diff.lines) {
    if (line.kind === 'gap') {
      result.push(undefined)
    } else if (line.kind === 'removed') {
      result.push(before[beforeLine])
      beforeLine += 1
    } else {
      result.push(after[afterLine])
      afterLine += 1
      if (line.kind === 'context') beforeLine += 1
    }
  }
  return result
}

function sideText(diff: ToolDiff, excluded: 'added' | 'removed'): string {
  return diff.lines
    .filter((line) => line.kind !== 'gap' && line.kind !== excluded)
    .map((line) => line.text)
    .join('\n')
}

/** Split tokens at line ends, with offsets counted from each line's start. */
function tokensByLine(text: string, tokens: readonly CodeToken[]): CodeToken[][] {
  if (tokens.length === 0) return []
  const result: CodeToken[][] = []
  let start = 0
  let index = 0
  for (const line of text.split('\n')) {
    const end = start + line.length
    const own: CodeToken[] = []
    while (index < tokens.length && tokens[index].start < end) {
      const token = tokens[index]
      if (token.end > start) {
        own.push({
          start: Math.max(token.start, start) - start,
          end: Math.min(token.end, end) - start,
          className: token.className,
        })
      }
      // A token that runs past this line also belongs to the next one.
      if (token.end > end) break
      index += 1
    }
    result.push(own)
    start = end + 1
  }
  return result
}
