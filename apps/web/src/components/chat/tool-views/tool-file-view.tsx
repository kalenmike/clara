import { useMemo } from 'react'

import { useSegmentRanges } from '@/components/chat/find-highlight'
import { HighlightedText } from '@/components/chat/highlighted-text'
import { useCodeTokens } from '@/components/code/use-code-tokens'
import type { FileOutput } from '@/features/chat/tool-view'

/** The part of a file an agent read, with the file's own line numbers. */
export function ToolFileView({
  file,
  segmentID,
  noteSegmentID,
}: {
  file: FileOutput
  segmentID: string
  noteSegmentID: string
}) {
  const ranges = useSegmentRanges(segmentID)
  const noteRanges = useSegmentRanges(noteSegmentID)
  const tokens = useCodeTokens(file.text, { filename: file.filename })
  const numbers = useMemo(
    () =>
      file.text
        .split('\n')
        .map((_, index) => file.firstLine + index)
        .join('\n'),
    [file.firstLine, file.text]
  )

  return (
    <div className="space-y-1">
      {/* Lines do not wrap, so the numbers beside them stay aligned. */}
      <div className="thread-message-small flex max-h-72 overflow-auto rounded-md bg-muted/50 font-mono leading-relaxed">
        <pre
          aria-hidden
          className="sticky left-0 h-fit shrink-0 bg-muted px-2 py-2 text-right text-muted-foreground/60 select-none"
        >
          {numbers}
        </pre>
        <pre className="h-fit py-2 pr-2 pl-2 text-foreground">
          <HighlightedText text={file.text} ranges={ranges} segmentID={segmentID} tokens={tokens} />
        </pre>
      </div>
      {file.note && (
        <p className="break-words whitespace-pre-wrap text-muted-foreground/60">
          <HighlightedText text={file.note} ranges={noteRanges} segmentID={noteSegmentID} />
        </p>
      )}
    </div>
  )
}
