import type { ClaraPlanTodo } from '@clara/api-contract'
import { isRecord } from './format.ts'

/**
 * The list a to-do extension keeps, when the person installed one. Pi has no
 * such tool itself. Its example `todo` extension returns the whole list in the
 * result's details as `{ text, done }`; `{ content, status }` also works.
 */
export function planOf(
  toolName: string | undefined,
  details: unknown
): ClaraPlanTodo[] | undefined {
  if (!toolName || !/todo/i.test(toolName)) return undefined
  if (!isRecord(details) || !Array.isArray(details.todos)) return undefined
  return details.todos.flatMap((item): ClaraPlanTodo[] => {
    if (!isRecord(item)) return []
    const content = typeof item.content === 'string' ? item.content : item.text
    if (typeof content !== 'string' || !content.trim()) return []
    return [{ content: content.trim(), status: statusOf(item) }]
  })
}

function statusOf(item: Record<string, unknown>): ClaraPlanTodo['status'] {
  const { status } = item
  if (status === 'in_progress' || status === 'completed' || status === 'cancelled') return status
  return item.done === true ? 'completed' : 'pending'
}
