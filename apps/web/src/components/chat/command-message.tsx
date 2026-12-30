import type { MessageCommand } from '@clara/shared-types'
import { Badge } from '@clara/ui/components/badge'
import { cn } from '@clara/ui/lib/utils'
import { LineSegmentIcon } from '@phosphor-icons/react'
import { useSegmentRanges } from '@/components/chat/find-highlight'
import { HighlightedText } from '@/components/chat/highlighted-text'
import { InlineMarkdown, Markdown } from '@/components/chat/markdown'
import { transcriptSegmentIDs } from '@/features/chat/transcript-search'

/** The name of a command the person ran, set apart from the words around it. */
function CommandChip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <Badge variant="secondary" className={cn('max-w-full font-mono', className)}>
      <LineSegmentIcon aria-hidden="true" className="text-primary" />
      <span className="min-w-0 truncate">{children}</span>
    </Badge>
  )
}

/** A prompt that ran a command: its name, then the arguments as prose. */
export function CommandMessage({
  command,
  messageID,
}: {
  command: MessageCommand
  messageID: string
}) {
  const segmentID = transcriptSegmentIDs.userCommand(messageID)
  const ranges = useSegmentRanges(segmentID)
  const args = command.arguments
  return (
    <div
      className={cn(
        args?.includes('\n') ? 'space-y-2' : 'flex flex-wrap items-center gap-x-2 gap-y-1'
      )}
    >
      <CommandChip>
        <HighlightedText text={`/${command.name}`} ranges={ranges} segmentID={segmentID} />
      </CommandChip>
      {args ? (
        <div className="min-w-0">
          <Markdown breaks segmentPrefix={transcriptSegmentIDs.userText(messageID)}>
            {args}
          </Markdown>
        </div>
      ) : null}
    </div>
  )
}

/** The folded form, which sits inside a one-line summary. */
export function CommandPreview({ name, text }: { name: string; text: string }) {
  return (
    <>
      <CommandChip className="align-bottom">/{name}</CommandChip>
      {text ? (
        <>
          {' '}
          <InlineMarkdown>{text}</InlineMarkdown>
        </>
      ) : null}
    </>
  )
}
