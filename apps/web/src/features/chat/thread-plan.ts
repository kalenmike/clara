import type { ClaraHarnessConnection, ClaraPlanTodo, ClaraThread } from '@clara/api-contract'

export { findPlanTodos, parsePlanTodos } from '@clara/api-contract'

export type {
  ClaraPlanTodo as PlanTodo,
  ClaraPlanTodoStatus as PlanTodoStatus,
} from '@clara/api-contract'

/**
 * Whether asking for a plan can work. The answer comes from the harness, or
 * from the thread where it varies by model. An adapter from before the flag
 * existed says nothing, so asking stays possible there.
 */
export function canRequestPlan(
  harness: Pick<ClaraHarnessConnection, 'capabilities'> | undefined,
  thread: Pick<ClaraThread, 'todoTool'> | undefined
): boolean {
  return thread?.todoTool ?? harness?.capabilities?.todos !== false
}

/** Finished steps out of those still planned. A cancelled step is neither. */
export function planProgress(todos: readonly ClaraPlanTodo[]): {
  done: number
  total: number
  current: string | undefined
} {
  const planned = todos.filter((todo) => todo.status !== 'cancelled')
  return {
    done: planned.filter((todo) => todo.status === 'completed').length,
    total: planned.length,
    current: planned.find((todo) => todo.status === 'in_progress')?.content,
  }
}
