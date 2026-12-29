import type { ClaraThreadMessageAssistantTool } from '@clara/api-contract'
import { useSegmentRanges } from '@/components/chat/find-highlight'
import { HighlightedText } from '@/components/chat/highlighted-text'
import { PlanTodoList } from '@/components/chat/plan-todo-list'
import { ToolDiffView } from '@/components/chat/tool-views/tool-diff-view'
import { ToolFileView } from '@/components/chat/tool-views/tool-file-view'
import { useCodeTokens } from '@/components/code/use-code-tokens'
import { ExternalLink } from '@/components/external-link'
import {
  toolView,
  type ToolBody,
  type ToolDetail,
  type ToolOutput,
} from '@/features/chat/tool-view'
import { transcriptSegmentIDs } from '@/features/chat/transcript-search'
import { CodeBlock as KitCodeBlock, Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { SpinnerIcon } from '@phosphor-icons/react'

/** An opened tool call: its arguments, then its result, error, or progress. */
export function ToolCallBody({
  tool,
  messageID,
}: {
  tool: ClaraThreadMessageAssistantTool
  messageID: string
}) {
  const { details, body, outputs } = toolView(tool)
  const errorSegmentID = transcriptSegmentIDs.toolError(messageID, tool.id)

  return (
    <div className="space-y-2 py-1">
      {details.length > 0 && (
        <div className="flex max-h-40 flex-wrap gap-x-3 gap-y-0.5 overflow-auto">
          {details.map((detail, index) => (
            <Detail
              key={index}
              detail={detail}
              segmentID={transcriptSegmentIDs.toolDetail(messageID, tool.id, index)}
            />
          ))}
        </div>
      )}

      {body && <Body body={body} messageID={messageID} toolID={tool.id} />}

      {outputs.map(
        (output, index) =>
          output && (
            <Output
              key={index}
              output={output}
              segmentID={transcriptSegmentIDs.toolContent(messageID, tool.id, index)}
              noteSegmentID={transcriptSegmentIDs.toolContentNote(messageID, tool.id, index)}
            />
          )
      )}

      {tool.state.status === 'error' && (
        <Text
          as="div"
          size="inherit"
          tone="destructive"
          className="thread-message-small max-h-72 overflow-auto rounded-md border border-destructive/30 bg-destructive/5 p-2 break-words whitespace-pre-wrap"
        >
          <FindText text={tool.state.error.message} segmentID={errorSegmentID} />
        </Text>
      )}

      {tool.state.status === 'running' && (
        <Text as="div" size="tiny" tone="muted" className="flex items-center gap-2">
          <SpinnerIcon className="size-3 animate-spin" /> Running…
        </Text>
      )}
    </div>
  )
}

function FindText({ text, segmentID }: { text: string; segmentID: string }) {
  const ranges = useSegmentRanges(segmentID)
  return <HighlightedText text={text} ranges={ranges} segmentID={segmentID} />
}

function Detail({ detail, segmentID }: { detail: ToolDetail; segmentID: string }) {
  return (
    <span className="min-w-0 break-words whitespace-pre-wrap">
      {detail.label && <span className="text-muted-foreground/60">{detail.label}: </span>}
      <span className={cn(detail.label === 'exit' && 'text-destructive')}>
        <FindText text={detail.value} segmentID={segmentID} />
      </span>
    </span>
  )
}

function Body({ body, messageID, toolID }: { body: ToolBody; messageID: string; toolID: string }) {
  const segmentID = transcriptSegmentIDs.toolInput(messageID, toolID)
  switch (body.kind) {
    case 'diff':
      return <ToolDiffView diff={body.diff} filename={body.filename} segmentID={segmentID} />
    case 'code':
      return <CodeBlock text={body.text} language={body.language} segmentID={segmentID} />
    case 'todos':
      return (
        <PlanTodoList
          todos={body.todos}
          renderContent={(todo, index) => (
            <FindText
              text={todo.content}
              segmentID={transcriptSegmentIDs.toolTodo(messageID, toolID, index)}
            />
          )}
        />
      )
    case 'prompt':
      return (
        <KitCodeBlock
          className="thread-message-small max-h-72 overflow-auto rounded-md border-0 bg-muted/50"
          preClassName="p-2 font-sans leading-relaxed break-words whitespace-pre-wrap [font-size:inherit]"
        >
          <FindText text={body.text} segmentID={segmentID} />
        </KitCodeBlock>
      )
    case 'raw':
      return (
        <div>
          <Text
            as="div"
            size="micro"
            weight="medium"
            tone="muted"
            overline
            className="mb-1 tracking-wider"
          >
            Input
          </Text>
          <KitCodeBlock
            className="thread-message-small max-h-56 overflow-auto rounded-md border-0 bg-muted/50"
            preClassName="p-2 leading-relaxed break-words whitespace-pre-wrap [font-size:inherit]"
          >
            <FindText text={body.text} segmentID={segmentID} />
          </KitCodeBlock>
        </div>
      )
  }
}

export function CodeBlock({
  text,
  language,
  segmentID,
}: {
  text: string
  language: 'bash' | 'javascript'
  segmentID: string
}) {
  const ranges = useSegmentRanges(segmentID)
  const tokens = useCodeTokens(text, { name: language })
  return (
    <KitCodeBlock
      className="thread-message-small max-h-72 overflow-auto rounded-md border-0 bg-muted/50 text-foreground"
      preClassName="p-2 leading-relaxed break-words whitespace-pre-wrap [font-size:inherit]"
    >
      <HighlightedText text={text} ranges={ranges} segmentID={segmentID} tokens={tokens} />
    </KitCodeBlock>
  )
}

function Output({
  output,
  segmentID,
  noteSegmentID,
}: {
  output: ToolOutput
  segmentID: string
  noteSegmentID: string
}) {
  if (output.kind === 'file') {
    return <ToolFileView file={output} segmentID={segmentID} noteSegmentID={noteSegmentID} />
  }
  if (output.kind === 'text') {
    return (
      <KitCodeBlock
        className="thread-message-small max-h-72 overflow-auto rounded-md border-0 bg-muted/50"
        preClassName="p-2 leading-relaxed break-words whitespace-pre-wrap [font-size:inherit]"
      >
        <FindText text={output.text} segmentID={segmentID} />
      </KitCodeBlock>
    )
  }
  return (
    <ExternalLink
      href={output.uri}
      className="thread-message-small block truncate rounded-md border px-2 py-1 underline"
    >
      <FindText text={output.text} segmentID={segmentID} />
    </ExternalLink>
  )
}
