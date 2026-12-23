import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessage, ClaraThreadMessageAssistantTool } from '@clara/api-contract'
import { FindHighlightProvider } from '@/components/chat/find-highlight'
import { ToolCallBody } from '@/components/chat/tool-views/tool-call-body'
import {
  buildMatchRangeMap,
  buildTranscriptSegments,
  findTranscriptMatches,
} from '@/features/chat/transcript-search'

type Completed = Extract<ClaraThreadMessageAssistantTool['state'], { status: 'completed' }>

function tool(name: string, input: Completed['input'], text = 'ok') {
  return {
    type: 'tool',
    id: 'tool-1',
    name,
    state: { status: 'completed', input, content: [{ type: 'text', text }], metadata: {} },
    time: { created: 1, completed: 2 },
  } satisfies ClaraThreadMessageAssistantTool
}

/** Render with every find match for the query marked, as the transcript does. */
function find(part: ClaraThreadMessageAssistantTool, query: string) {
  const message = {
    id: 'm1',
    type: 'assistant',
    content: [part],
    time: { created: 1 },
  } as unknown as ClaraThreadMessage
  const segments = buildTranscriptSegments([{ type: 'message', key: 'message:m1', message }], {
    verbosity: { activity: true, debug: false },
  })
  const matches = findTranscriptMatches(segments, query)
  const html = renderToStaticMarkup(
    <FindHighlightProvider ranges={buildMatchRangeMap(matches)} currentMatchID={null} reveal={null}>
      <ToolCallBody tool={part} messageID="m1" />
    </FindHighlightProvider>
  )
  return { matches, marks: [...html.matchAll(/<mark[^>]*>([^<]*)<\/mark>/g)].map((m) => m[1]) }
}

describe('ToolCallBody', () => {
  it('keeps the labeled JSON view for unknown tools', () => {
    const html = renderToStaticMarkup(
      <ToolCallBody tool={tool('mcp__x__y', { a: 1 })} messageID="m1" />
    )
    expect(html).toContain('Input')
    expect(html).toContain('&quot;a&quot;: 1')
  })

  it('renders no output box when a call returned nothing', () => {
    const html = renderToStaticMarkup(
      <ToolCallBody tool={tool('bash', { command: 'true' }, '')} messageID="m1" />
    )
    expect(html.match(/<pre/g)).toHaveLength(1)
  })

  it('shows signs and counts for an edit', () => {
    const part = tool('edit', { path: 'x.ts', oldString: 'one', newString: 'two' })
    const html = renderToStaticMarkup(<ToolCallBody tool={part} messageID="m1" />)
    expect(html).toContain('>-</span>')
    expect(html).toContain('>+</span>')
    expect(html).toContain('+1')
    expect(html).not.toContain('oldString')
  })

  it.each([
    ['command', tool('Bash', { command: 'echo needle', description: 'a needle' }, 'needle')],
    ['read', tool('Read', { file_path: 'needle.ts' }, '1\ta needle\n2\tneedle')],
    ['edit', tool('edit', { path: 'x', oldString: 'a\nneedle', newString: 'a\nb needle' })],
    ['todos', tool('todowrite', { todos: [{ content: 'a needle', status: 'pending' }] })],
    ['subagent', tool('Task', { prompt: 'find the needle', subagent_type: 'needle' })],
    ['search', tool('grep', { pattern: 'needle', path: '/r' }, '/r/a: needle')],
    ['unknown', tool('mcp__x__y', { q: 'needle' }, 'needle')],
  ])('marks every find match in a %s call', (_, part) => {
    const { matches, marks } = find(part, 'needle')
    expect(matches.length).toBeGreaterThan(0)
    expect(marks).toEqual(matches.map(() => 'needle'))
  })

  it('shows the rest of a long diff when a match is in it', () => {
    const content = [...Array.from({ length: 400 }, (_, i) => `line ${i}`), 'needle'].join('\n')
    const part = tool('write', { path: 'x', content })
    const html = renderToStaticMarkup(<ToolCallBody tool={part} messageID="m1" />)
    expect(html).toContain('Show all 401 lines')
    expect(html).not.toContain('needle')
    expect(find(part, 'needle').marks).toEqual(['needle'])
  })
})
