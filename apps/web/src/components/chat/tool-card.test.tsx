import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessageAssistantTool } from '@clara/api-contract'
import { ToolCard } from '@/components/chat/tool-card'

function render(state: ClaraThreadMessageAssistantTool['state'], completed?: number) {
  return renderToStaticMarkup(
    <ToolCard
      messageID="message-1"
      tool={{
        id: 'tool-1',
        type: 'tool',
        name: 'read',
        state,
        time: { created: 1_000, completed },
      }}
    />
  )
}

const input = { path: 'README.md' }

describe('ToolCard', () => {
  it('shows a done call as a plain line ending in its duration', () => {
    const html = render(
      { status: 'completed', input, content: [{ type: 'text', text: 'ok' }] },
      3_000
    )

    expect(html).toContain('aria-label="Done"')
    expect(html).toContain('README.md')
    expect(html).toMatch(/2(\.0)?s<\/span><\/button>/)
    expect(html).not.toContain('bg-card')
    expect(html).not.toContain('data-slot="badge"')
  })

  it('spins while a call streams its input or runs', () => {
    for (const html of [
      render({ status: 'streaming', input: '{"pa' }),
      render({ status: 'running', input, metadata: {} }),
    ]) {
      expect(html).toContain('aria-label="Running"')
      expect(html).toContain('animate-spin')
    }
  })

  it('opens a failed call on its error', () => {
    const html = render({
      status: 'error',
      input,
      error: { type: 'unknown', message: 'File not found' },
    })

    expect(html).toContain('aria-label="Failed"')
    expect(html).toContain('File not found')
  })
})
