import type { ClaraPlanTodo, ClaraPlanTodoStatus } from '@clara/api-contract'

const CREATED = /^Task #(\S+) created successfully/
const UPDATED = /^Updated task #/
const STATUSES = new Set<string>(['pending', 'in_progress', 'completed'])

type Call = { name: string; input: Record<string, unknown> }

/**
 * Claude Code's task tools change one item per call, so no single call holds
 * the whole list. This replays them in order and returns the list after each.
 * `TodoWrite` sends the whole list itself and needs none of this.
 */
export class TaskList {
  private readonly calls = new Map<string, Call>()
  private tasks = new Map<string, ClaraPlanTodo>()

  called(toolID: string, name: string, input: unknown): void {
    if (name !== 'TaskCreate' && name !== 'TaskUpdate') return
    if (!input || typeof input !== 'object' || Array.isArray(input)) return
    this.calls.set(toolID, { name, input: input as Record<string, unknown> })
  }

  /** The list after a successful call, or undefined when it changed nothing. */
  completed(toolID: string, result: string): ClaraPlanTodo[] | undefined {
    const call = this.calls.get(toolID)
    if (!call) return undefined
    this.calls.delete(toolID)
    const changed =
      call.name === 'TaskCreate' ? this.create(call.input, result) : this.update(call.input, result)
    return changed ? [...this.tasks.values()] : undefined
  }

  private create(input: Record<string, unknown>, result: string): boolean {
    const id = CREATED.exec(result)?.[1]
    const content = textOf(input.subject)
    if (!id || !content) return false
    // A new task after everything is finished starts the next piece of work.
    if ([...this.tasks.values()].every((task) => task.status === 'completed')) {
      this.tasks = new Map()
    }
    this.tasks.set(id, { content, status: 'pending' })
    return true
  }

  private update(input: Record<string, unknown>, result: string): boolean {
    const id = textOf(input.taskId)
    const task = id ? this.tasks.get(id) : undefined
    if (!id || !task || !UPDATED.test(result)) return false
    if (input.status === 'deleted') return this.tasks.delete(id)
    this.tasks.set(id, {
      content: textOf(input.subject) ?? task.content,
      status:
        typeof input.status === 'string' && STATUSES.has(input.status)
          ? (input.status as ClaraPlanTodoStatus)
          : task.status,
    })
    return true
  }
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
