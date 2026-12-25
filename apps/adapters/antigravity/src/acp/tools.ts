import type { ClaraJsonValue, ClaraToolContent } from '@clara/api-contract'
import { isRecord, type AcpToolCall } from './types.ts'

type ToolInput = Record<string, ClaraJsonValue>

/**
 * Clara's clients recognize common tool names and arguments and show a command
 * or a diff for them. Rename Antigravity's core tools to those; any other tool
 * keeps its own name and input.
 */
export function toolInput(call: AcpToolCall): { name: string; input: ToolInput } {
  const input = (call.rawInput ?? call.args ?? {}) as ToolInput
  const name = call.name ?? call.kind ?? 'tool'
  const path = input.Path
  switch (name) {
    case 'run_command':
      if (typeof input.CommandLine !== 'string') break
      return {
        name: 'bash',
        input: {
          command: input.CommandLine,
          ...(typeof input.toolSummary === 'string' ? { description: input.toolSummary } : {}),
        },
      }
    case 'read_file': {
      if (typeof path !== 'string') break
      const { StartLine: start, EndLine: end } = input
      return {
        name: 'read',
        input: {
          path,
          ...(typeof start === 'number' ? { offset: start } : {}),
          ...(typeof start === 'number' && typeof end === 'number' && end >= start
            ? { limit: end - start + 1 }
            : {}),
        },
      }
    }
    case 'write_file':
      if (typeof path !== 'string' || typeof input.Content !== 'string') break
      return { name: 'write', input: { path, content: input.Content } }
    case 'edit_file': {
      if (typeof path !== 'string') break
      if (typeof input.Target === 'string' && typeof input.Replacement === 'string') {
        return { name: 'edit', input: { path, oldText: input.Target, newText: input.Replacement } }
      }
      // One call can carry several edits; the protocol sends a diff for each.
      const edits = diffs(call).map((diff) => ({ oldText: diff.oldText, newText: diff.newText }))
      // The name must hold from the start; the diffs only come with the result.
      return { name: 'edit', input: edits.length > 0 ? { path, edits } : input }
    }
  }
  return { name, input }
}

export function toolContent(call: AcpToolCall): [ClaraToolContent, ...ClaraToolContent[]] {
  const content: ClaraToolContent[] = []
  for (const item of call.content ?? []) {
    const block = item.content
    if (item.type === 'content' && block?.type === 'text' && typeof block.text === 'string') {
      content.push({ type: 'text', text: block.text })
    } else if (item.type === 'content' && block?.type === 'image' && block.data) {
      const mime = block.mimeType ?? 'image/png'
      content.push({ type: 'file', uri: `data:${mime};base64,${block.data}`, mime, name: 'image' })
    } else if (item.type === 'diff' && item.path) {
      content.push({ type: 'text', text: `Changed ${item.path}` })
    }
  }
  const [first, ...rest] = content
  return first ? [first, ...rest] : [{ type: 'text', text: '' }]
}

export function toolMetadata(call: AcpToolCall): ToolInput | undefined {
  const exit = isRecord(call.rawOutput) ? call.rawOutput.exit_code : undefined
  return typeof exit === 'number' ? { exit } : undefined
}

export function toolError(call: AcpToolCall): string {
  const text = toolContent(call)
    .flatMap((item) => (item.type === 'text' ? [item.text] : []))
    .join('\n')
    .trim()
  return text || 'The tool failed'
}

function diffs(call: AcpToolCall): { oldText: string; newText: string }[] {
  return (call.content ?? []).flatMap((item) =>
    item.type === 'diff' && typeof item.newText === 'string'
      ? [{ oldText: item.oldText ?? '', newText: item.newText }]
      : []
  )
}
