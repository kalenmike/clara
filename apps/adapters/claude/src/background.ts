import type {
  ClaraBackgroundWork,
  ClaraBackgroundWorkKind,
  ClaraThreadBackgroundWork,
} from '@clara/api-contract'
import type { ClaudeTaskEvent } from './sdk.ts'

/** Remembered tool calls per thread, enough to name the call a task started from. */
const TOOL_MEMORY = 64
/** Progress frames can arrive several times a second; forward at most one per interval. */
const UPDATE_INTERVAL_MS = 5_000
const MAX_TEXT = 400

const COMMAND_TASKS = new Set(['local_bash', 'monitor'])
const AGENT_TASKS = new Set(['local_agent', 'remote_agent', 'in_process_teammate'])
/** Task types that report `is_backgrounded`; others are background by nature. */
const FOREGROUND_CAPABLE = new Set(['local_bash', 'local_agent'])

type ToolCall = {
  name?: string
  input?: Record<string, unknown>
  assistantMessageID?: string
}

type Tracked = {
  work: ClaraBackgroundWork
  /** Whether the work is in the background and so reported to the hub. */
  visible: boolean
  lastSentAt: number
}

type BackgroundEventType =
  'thread.background.started' | 'thread.background.updated' | 'thread.background.ended'

export type BackgroundEmit = (
  type: BackgroundEventType,
  data: { threadID: string; work: ClaraBackgroundWork }
) => void

/**
 * Tracks Claude Code tasks that keep running after their tool call returned,
 * so the hub can show work that still uses the device while the Thread is
 * idle. Foreground tasks are tracked silently and reported once they move to
 * the background; the tool call already covers them until then.
 */
export class BackgroundWorkTracker {
  private readonly emit: BackgroundEmit
  private readonly now: () => number
  private readonly tasks = new Map<string, Map<string, Tracked>>()
  private readonly tools = new Map<string, Map<string, ToolCall>>()

  constructor(emit: BackgroundEmit, now: () => number = Date.now) {
    this.emit = emit
    this.now = now
  }

  /** Remember a tool call so a task started by it can carry its name and command. */
  noteTool(threadId: string, toolID: string, call: ToolCall): void {
    let calls = this.tools.get(threadId)
    if (!calls) {
      calls = new Map()
      this.tools.set(threadId, calls)
    }
    const existing = calls.get(toolID)
    calls.delete(toolID)
    calls.set(toolID, {
      ...existing,
      ...(call.name ? { name: call.name } : {}),
      ...(call.input ? { input: call.input } : {}),
      ...(call.assistantMessageID ? { assistantMessageID: call.assistantMessageID } : {}),
    })
    while (calls.size > TOOL_MEMORY) {
      const oldest = calls.keys().next().value
      if (oldest === undefined) break
      calls.delete(oldest)
    }
  }

  apply(threadId: string, event: ClaudeTaskEvent): void {
    switch (event.type) {
      case 'task-started':
        this.started(threadId, event)
        return
      case 'task-updated':
        this.updated(threadId, event)
        return
      case 'task-progress':
        this.progress(threadId, event)
        return
      case 'task-ended':
        this.end(threadId, event.taskID, event.status, event.summary)
        return
      case 'tasks-changed':
        this.replace(threadId, event.tasks)
        return
    }
  }

  /** True while the thread has background work that still runs. */
  running(threadId: string): boolean {
    for (const tracked of this.tasks.get(threadId)?.values() ?? []) {
      if (tracked.visible) return true
    }
    return false
  }

  /** Every running background task, for hub snapshots. */
  list(): ClaraThreadBackgroundWork[] {
    const result: ClaraThreadBackgroundWork[] = []
    for (const [threadID, tasks] of this.tasks) {
      for (const tracked of tasks.values()) {
        if (tracked.visible) result.push({ threadID, work: { ...tracked.work } })
      }
    }
    return result
  }

  /** True while this visible background task is still tracked. */
  has(threadId: string, taskID: string): boolean {
    return this.tasks.get(threadId)?.get(taskID)?.visible === true
  }

  /** Mark a visible background task stopped and report it ended. */
  stop(threadId: string, taskID: string): boolean {
    if (!this.has(threadId, taskID)) return false
    this.end(threadId, taskID, 'stopped')
    return true
  }

  /** The Claude Code process for the thread ended; its tasks ended with it. */
  endThread(threadId: string): void {
    const tasks = this.tasks.get(threadId)
    if (tasks) {
      for (const taskID of [...tasks.keys()]) this.end(threadId, taskID, 'stopped')
    }
    this.tasks.delete(threadId)
    this.tools.delete(threadId)
  }

  private started(threadId: string, event: Extract<ClaudeTaskEvent, { type: 'task-started' }>) {
    const now = this.now()
    const call = event.toolUseID ? this.tools.get(threadId)?.get(event.toolUseID) : undefined
    const kind = kindFor(event.taskType)
    const command = kind === 'command' ? commandOf(call?.input) : undefined
    const existing = this.tasks.get(threadId)?.get(event.taskID)
    const work: ClaraBackgroundWork = {
      id: event.taskID,
      kind,
      name: nameFor(kind, event, call),
      status: 'running',
      ...(event.description ? { description: clip(event.description) } : {}),
      ...(command ? { command } : {}),
      ...(event.toolUseID ? { toolID: event.toolUseID } : {}),
      ...(call?.assistantMessageID ? { assistantMessageID: call.assistantMessageID } : {}),
      time: { started: existing?.work.time.started ?? now, updated: now },
    }
    const backgrounded =
      event.backgrounded ?? !(event.taskType && FOREGROUND_CAPABLE.has(event.taskType))
    const tracked: Tracked = { work, visible: false, lastSentAt: 0 }
    this.taskMap(threadId).set(event.taskID, tracked)
    if (backgrounded || existing?.visible) this.show(threadId, tracked)
  }

  private updated(threadId: string, event: Extract<ClaudeTaskEvent, { type: 'task-updated' }>) {
    const tracked = this.tasks.get(threadId)?.get(event.taskID)
    if (!tracked) return
    if (event.status === 'completed' || event.status === 'failed' || event.status === 'killed') {
      this.end(
        threadId,
        event.taskID,
        event.status === 'killed' ? 'stopped' : event.status,
        event.error
      )
      return
    }
    if (event.description) tracked.work.description = clip(event.description)
    tracked.work.time.updated = this.now()
    if (event.backgrounded === true && !tracked.visible) {
      this.show(threadId, tracked)
      return
    }
    if (tracked.visible) this.send(threadId, tracked, 'thread.background.updated', true)
  }

  private progress(threadId: string, event: Extract<ClaudeTaskEvent, { type: 'task-progress' }>) {
    const tracked = this.tasks.get(threadId)?.get(event.taskID)
    if (!tracked) return
    if (event.summary) tracked.work.summary = clip(event.summary)
    if (event.description) tracked.work.description = clip(event.description)
    tracked.work.time.updated = this.now()
    if (tracked.visible) this.send(threadId, tracked, 'thread.background.updated', false)
  }

  private replace(
    threadId: string,
    tasks: Extract<ClaudeTaskEvent, { type: 'tasks-changed' }>['tasks']
  ) {
    const live = new Set(tasks.map((task) => task.taskID))
    const tracked = this.tasks.get(threadId)
    for (const [taskID, entry] of tracked ?? []) {
      if (entry.visible && !live.has(taskID)) this.end(threadId, taskID, 'completed')
    }
    for (const task of tasks) {
      const entry = this.tasks.get(threadId)?.get(task.taskID)
      if (entry) {
        // Every task in this list runs in the background.
        if (!entry.visible) this.show(threadId, entry)
        continue
      }
      this.started(threadId, {
        type: 'task-started',
        taskID: task.taskID,
        description: task.description,
        taskType: task.taskType,
        ...(task.subagentType ? { subagentType: task.subagentType } : {}),
        backgrounded: true,
      })
    }
  }

  private end(
    threadId: string,
    taskID: string,
    status: 'completed' | 'failed' | 'stopped',
    summary?: string
  ): void {
    const tasks = this.tasks.get(threadId)
    const tracked = tasks?.get(taskID)
    if (!tasks || !tracked) return
    tasks.delete(taskID)
    if (tasks.size === 0) this.tasks.delete(threadId)
    if (!tracked.visible) return
    const now = this.now()
    tracked.work.status = status
    if (summary) tracked.work.summary = clip(summary)
    tracked.work.time.updated = now
    tracked.work.time.completed = now
    this.emit('thread.background.ended', { threadID: threadId, work: { ...tracked.work } })
  }

  private show(threadId: string, tracked: Tracked): void {
    tracked.visible = true
    this.send(threadId, tracked, 'thread.background.started', true)
  }

  private send(
    threadId: string,
    tracked: Tracked,
    type: BackgroundEventType,
    force: boolean
  ): void {
    const now = this.now()
    if (!force && now - tracked.lastSentAt < UPDATE_INTERVAL_MS) return
    tracked.lastSentAt = now
    this.emit(type, {
      threadID: threadId,
      work: { ...tracked.work, time: { ...tracked.work.time } },
    })
  }

  private taskMap(threadId: string): Map<string, Tracked> {
    let tasks = this.tasks.get(threadId)
    if (!tasks) {
      tasks = new Map()
      this.tasks.set(threadId, tasks)
    }
    return tasks
  }
}

function kindFor(taskType: string | undefined): ClaraBackgroundWorkKind {
  if (taskType && COMMAND_TASKS.has(taskType)) return 'command'
  if (taskType && AGENT_TASKS.has(taskType)) return 'agent'
  return 'tool'
}

function nameFor(
  kind: ClaraBackgroundWorkKind,
  event: Extract<ClaudeTaskEvent, { type: 'task-started' }>,
  call: ToolCall | undefined
): string {
  if (kind === 'agent') return event.subagentType ?? call?.name ?? 'agent'
  if (event.workflowName) return event.workflowName
  return call?.name ?? event.taskType ?? (kind === 'command' ? 'shell' : 'task')
}

function commandOf(input: Record<string, unknown> | undefined): string | undefined {
  const command = input?.command
  return typeof command === 'string' && command.trim() ? clip(command.trim()) : undefined
}

function clip(value: string): string {
  return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT - 1)}…` : value
}
