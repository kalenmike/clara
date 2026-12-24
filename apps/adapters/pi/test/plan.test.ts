import { describe, expect, it } from 'vitest'
import { planOf } from '../src/pi/plan.ts'

describe('planOf', () => {
  it("reads the list Pi's example to-do extension returns", () => {
    const todos = [
      { id: 1, text: 'First', done: true },
      { id: 2, text: 'Second', done: false },
    ]
    expect(planOf('todo', { action: 'list', todos, nextId: 3 })).toEqual([
      { content: 'First', status: 'completed' },
      { content: 'Second', status: 'pending' },
    ])
  })

  it('ignores other tools and results without a list', () => {
    expect(planOf('bash', { todos: [] })).toBeUndefined()
    expect(planOf('todo', undefined)).toBeUndefined()
  })
})
