import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ToolCallRow } from '@/components/chat/tool-call-list'
import type { ToolCall } from '@/features/chat/tool-calls'

const call: ToolCall = {
  id: 'tool:message:tool-1',
  messageID: 'message',
  toolID: 'tool-1',
  label: 'pnpm test',
  description: 'Run the test suite',
  status: 'completed',
  exit: 0,
  started: 1,
  completed: 1201,
}

function render(overrides: Partial<ToolCall> = {}) {
  return renderToStaticMarkup(<ToolCallRow call={{ ...call, ...overrides }} onSelect={() => {}} />)
}

describe('ToolCallRow', () => {
  it('shows the command, then the description, then status and time', () => {
    const html = render()
    const positions = ['pnpm test</span>', 'Run the test suite', 'done · 1.2s'].map((text) =>
      html.indexOf(text)
    )

    expect(html).toContain('<button')
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
  })

  it('shows the exit code of a failed command', () => {
    expect(render({ status: 'error', exit: 2 })).toContain('failed · exit 2 · 1.2s')
  })

  it('shows a running call without a time', () => {
    expect(render({ status: 'running', exit: undefined, completed: undefined })).toContain(
      '>running</span>'
    )
  })
})
