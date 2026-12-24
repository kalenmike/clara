import type { ClaraPlanTodo } from '@clara/api-contract'

export { findPlanTodos, parsePlanTodos } from '@clara/api-contract'

export type {
  ClaraPlanTodo as PlanTodo,
  ClaraPlanTodoStatus as PlanTodoStatus,
} from '@clara/api-contract'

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
