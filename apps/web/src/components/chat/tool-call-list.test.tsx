import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ToolCallList, ToolCallRow } from '@/components/chat/tool-call-list'
import type { ToolCall } from '@/features/chat/tool-calls'
import { TOOL_TONE_CLASSES } from '@/features/chat/tool-tone'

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

  it('keeps the command out of the tooltip', () => {
    expect(render()).toContain('title="Click to open in messages"')
    expect(render()).not.toContain('title="pnpm test"')
  })

  it('shows the exit code of a failed command', () => {
    expect(render({ status: 'error', exit: 2 })).toContain('failed · exit 2 · 1.2s')
  })

  it('shows a running call without a time', () => {
    expect(render({ status: 'running', exit: undefined, completed: undefined })).toContain(
      '>running</span>'
    )
  })

  it('marks a running background call', () => {
    expect(
      render({ status: 'running', background: true, exit: undefined, completed: undefined })
    ).toContain('>running · background</span>')
  })

  it('colors the tool name of a call that is not a command', () => {
    const html = render({ label: 'Read src/app.ts', toolName: 'Read' })

    expect(html).toContain(`<span class="${TOOL_TONE_CLASSES.look}">Read</span>`)
    expect(html).toContain('> src/app.ts</span>')
  })
})

describe('ToolCallList', () => {
  it('ends the scroll area with a line and hides the header shadow until scrolled', () => {
    const html = renderToStaticMarkup(
      <ToolCallList
        threadID="thread-1"
        messages={[]}
        backgroundToolIDs={new Set()}
        onSelect={() => {}}
      />
    )

    expect(html).toMatch(/^<div class="relative border-b">/)
    expect(html).toMatch(/aria-hidden="true" class="[^"]*opacity-0/)
    expect(html).toContain('No tool calls yet.')
  })
})
