import { findPlanTodos } from '@clara/api-contract'
import { describe, expect, it } from 'vitest'
import { TaskList } from '../src/task-list.ts'
import { mapTranscript, type TranscriptEntry } from '../src/transcript.ts'

let next = 0
function run(tasks: TaskList, name: string, input: Record<string, unknown>, result: string) {
  const id = `toolu_${(next += 1)}`
  tasks.called(id, name, input)
  return tasks.completed(id, result)
}

function create(tasks: TaskList, id: number, subject: string) {
  return run(
    tasks,
    'TaskCreate',
    { subject, description: '' },
    `Task #${id} created successfully: ${subject}`
  )
}

describe('TaskList', () => {
  it('builds the whole list from one-item calls', () => {
    const tasks = new TaskList()
    create(tasks, 1, 'Read the code')
    create(tasks, 2, 'Fix it')

    expect(
      run(tasks, 'TaskUpdate', { taskId: '1', status: 'completed' }, 'Updated task #1 status')
    ).toEqual([
      { content: 'Read the code', status: 'completed' },
      { content: 'Fix it', status: 'pending' },
    ])
    expect(
      run(tasks, 'TaskUpdate', { taskId: '2', status: 'deleted' }, 'Updated task #2 deleted')
    ).toEqual([{ content: 'Read the code', status: 'completed' }])
  })

  it('ignores refused calls, unknown tasks, and other tools', () => {
    const tasks = new TaskList()
    expect(
      run(tasks, 'TaskCreate', { subject: 'No' }, 'Only the main conversation')
    ).toBeUndefined()
    expect(
      run(tasks, 'TaskUpdate', { taskId: '9', status: 'completed' }, 'Updated task #9 status')
    ).toBeUndefined()
    expect(run(tasks, 'Bash', { command: 'ls' }, 'ok')).toBeUndefined()
  })

  it('starts over once every earlier task is finished', () => {
    const tasks = new TaskList()
    create(tasks, 1, 'Old work')
    run(tasks, 'TaskUpdate', { taskId: '1', status: 'completed' }, 'Updated task #1 status')

    expect(create(tasks, 2, 'New work')).toEqual([{ content: 'New work', status: 'pending' }])
  })
})

function call(id: string, name: string, input: Record<string, unknown>, result: string) {
  return [
    {
      type: 'assistant',
      message: { id: `msg_${id}`, content: [{ type: 'tool_use', id, name, input }] },
    },
    {
      type: 'user',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: id, content: result }],
      },
    },
  ] satisfies TranscriptEntry[]
}

describe('Claude plans in a transcript', () => {
  it('reads the list the task tools built and hands it to a live session', () => {
    const tasks = new TaskList()
    const messages = mapTranscript(
      [
        ...call('a', 'TaskCreate', { subject: 'First' }, 'Task #1 created successfully: First'),
        ...call('b', 'TaskCreate', { subject: 'Second' }, 'Task #2 created successfully: Second'),
        ...call(
          'c',
          'TaskUpdate',
          { taskId: '1', status: 'in_progress' },
          'Updated task #1 status'
        ),
        ...call('d', 'Bash', { command: 'ls' }, 'ok'),
      ],
      0,
      'anthropic',
      {},
      tasks
    )

    expect(findPlanTodos(messages)).toEqual([
      { content: 'First', status: 'in_progress' },
      { content: 'Second', status: 'pending' },
    ])
    expect(create(tasks, 3, 'Third')).toHaveLength(3)
  })

  it('reads the whole-list tool', () => {
    const todos = [{ content: 'Only', status: 'pending', activeForm: 'Doing' }]
    expect(findPlanTodos(mapTranscript(call('a', 'TodoWrite', { todos }, 'ok'), 0, 'x'))).toEqual([
      { content: 'Only', status: 'pending' },
    ])
  })
})
