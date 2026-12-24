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
  it('puts the status icon, command, and time above the description', () => {
    const html = render()
    const positions = ['aria-label="Done"', 'pnpm test</span>', '1.2s', 'Run the test suite'].map(
      (text) => html.indexOf(text)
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
    const html = render({ status: 'error', exit: 2 })

    expect(html).toContain('aria-label="Failed"')
    expect(html).toContain('exit 2 · 1.2s')
  })

  it('names a timeout or kill beside the failed icon', () => {
    for (const [status, text] of [
      ['timeout', 'timed out · 1.2s'],
      ['killed', 'killed · 1.2s'],
    ] as const) {
      const html = render({ status })
      expect(html).toContain('aria-label="Failed"')
      expect(html).toContain(text)
    }
  })

  it('shows a running call without a time', () => {
    const html = render({ status: 'running', exit: undefined, completed: undefined })

    expect(html).toContain('aria-label="Running"')
    expect(html).toMatch(/text-emerald-500[^>]*><svg/)
    expect(html).not.toContain('tabular-nums')
  })

  it('marks a running background call', () => {
    const html = render({
      status: 'running',
      background: true,
      exit: undefined,
      completed: undefined,
    })

    expect(html).toContain('aria-label="Running"')
    expect(html).toContain('>background</span>')
  })

  it('colors the tool name of a call that is not a command', () => {
    const html = render({ label: 'Read src/app.ts', toolName: 'Read' })

    expect(html).toContain(`<span class="${TOOL_TONE_CLASSES.look}">Read</span>`)
    expect(html).toContain('> src/app.ts</span>')
    expect(html).not.toContain('$ ')
    expect(render()).toContain('$ ')
  })
})

describe('ToolCallList', () => {
  it('leaves the closing line to the next section and hides the header shadow until scrolled', () => {
    const html = renderToStaticMarkup(
      <ToolCallList
        threadID="thread-1"
        messages={[]}
        backgroundToolIDs={new Set()}
        onSelect={() => {}}
      />
    )

    expect(html).toMatch(/^<div class="relative">/)
    expect(html).toMatch(/aria-hidden="true" class="[^"]*opacity-0/)
    expect(html).toContain('No tool calls yet.')
  })
})
