import type { ClaraJsonValue } from './json.ts'
import type { ClaraThreadMessage, ClaraThreadMessageAssistantTool } from './messages.ts'
import type { ClaraPlanTodo, ClaraPlanTodoStatus } from './plan.ts'

const STATUSES = new Set<ClaraPlanTodoStatus>(['pending', 'in_progress', 'completed', 'cancelled'])

/**
 * Reading the plan list is the only contract helper the browser calls at
 * runtime, so it lives in its own module and reaches the zod schemas through
 * type-only imports. Importing it must never pull a schema (and zod) into the
 * web bundle.
 *
 * No harness API exposes todos, so read the newest completed to-do call in the
 * transcript. An empty list means the agent cleared the plan.
 *
 * A fork copies the parent's transcript, including its to-do calls, but
 * the copies keep the parent's creation times. `forkedAt` is the child's
 * creation time: plans written before it belong to the parent and stay hidden
 * so the branch starts with its own checklist.
 */
export function findPlanTodos(
  messages: ClaraThreadMessage[],
  options: { forkedAt?: number } = {}
): ClaraPlanTodo[] | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.type !== 'assistant') continue

    for (let partIndex = message.content.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = message.content[partIndex]
      if (part.type !== 'tool' || !isPlanCall(part)) continue
      if (part.state.status !== 'completed') continue
      if (options.forkedAt !== undefined && message.time.created < options.forkedAt) {
        return undefined
      }
      return planOf(part) ?? parsePlanTodos(part.state.input.todos)
    }
  }

  return undefined
}

/** Tool result metadata that carries the whole list after a call. */
export function planMetadata(todos: readonly ClaraPlanTodo[]): Record<string, ClaraJsonValue> {
  return {
    clara: { plan: todos.map(({ content, status }) => ({ content, status })) },
  }
}

/**
 * Whether a call writes the agent's to-do list. OpenCode's `todowrite` and
 * Claude Code's `TodoWrite` send the whole list as input. An adapter whose
 * harness works any other way attaches the list with `planMetadata`.
 */
export function isPlanCall(part: ClaraThreadMessageAssistantTool): boolean {
  return part.name.toLowerCase() === 'todowrite' || planOf(part) !== undefined
}

function planOf(part: ClaraThreadMessageAssistantTool): ClaraPlanTodo[] | undefined {
  if (part.state.status !== 'completed') return undefined
  const clara = part.state.metadata?.clara
  if (typeof clara !== 'object' || clara === null || Array.isArray(clara)) return undefined
  return parsePlanTodos(clara.plan)
}

/** Read a `todos` tool argument, dropping entries that are not valid todos. */
export function parsePlanTodos(value: ClaraJsonValue | undefined): ClaraPlanTodo[] | undefined {
  if (!Array.isArray(value)) return undefined

  const todos: ClaraPlanTodo[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
    const content = item.content
    const status = item.status
    if (typeof content !== 'string' || content.trim().length === 0) continue
    if (typeof status !== 'string' || !STATUSES.has(status as ClaraPlanTodoStatus)) continue
    todos.push({ content: content.trim(), status: status as ClaraPlanTodoStatus })
  }

  return todos
}
