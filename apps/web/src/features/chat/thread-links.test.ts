import { describe, expect, it } from 'vitest'
import type {
  ClaraThreadMessage,
  ClaraThreadMessageAssistantContent,
  ClaraThreadMessageAssistantTool,
} from '@clara/api-contract'
import { collectThreadLinks } from '@/features/chat/thread-links'

function user(text: string, created = 100): ClaraThreadMessage {
  return { id: `user-${created}`, type: 'user', text, time: { created } }
}

function assistant(
  content: ClaraThreadMessageAssistantContent[],
  created = 100
): ClaraThreadMessage {
  return {
    id: `assistant-${created}`,
    type: 'assistant',
    agent: 'opencode',
    model: { id: 'gpt', providerID: 'openai' },
    content,
    time: { created },
  } as ClaraThreadMessage
}

function text(value: string): ClaraThreadMessageAssistantContent {
  return { type: 'text', text: value }
}

function tool(
  state: ClaraThreadMessageAssistantTool['state'],
  created = 100
): ClaraThreadMessageAssistantTool {
  return { type: 'tool', id: 'tool-1', name: 'webfetch', state, time: { created } }
}

describe('collectThreadLinks', () => {
  it('reads Markdown, reference, and bare links from prose and skips code and other schemes', () => {
    const message = assistant([
      text(
        [
          'See [the docs](https://example.com/docs) and [reference][ref].',
          '',
          'Bare https://example.com/bare and <https://example.com/auto>.',
          '',
          'Inline `https://example.com/code` and:',
          '',
          '```',
          'https://example.com/block',
          '```',
          '',
          'Local [notes](notes.md), [file](file:///tmp/a.png), and [mail](mailto:a@example.com).',
          '',
          '[ref]: https://example.com/reference',
        ].join('\n')
      ),
    ])

    expect(collectThreadLinks([message]).links).toEqual([
      { url: 'https://example.com/auto', time: 100 },
      { url: 'https://example.com/bare', time: 100 },
      { url: 'https://example.com/reference', label: 'reference', time: 100 },
      { url: 'https://example.com/docs', label: 'the docs', time: 100 },
    ])
  })

  it('includes links the person sent and notices without scanning system or shell records', () => {
    const messages: ClaraThreadMessage[] = [
      user('Please read https://example.com/prompt', 10),
      {
        id: 'synthetic',
        type: 'synthetic',
        text: 'Opened https://example.com/notice',
        time: { created: 20 },
      },
      {
        id: 'system',
        type: 'system',
        text: 'https://example.com/system',
        time: { created: 30 },
      },
      {
        id: 'shell',
        type: 'shell',
        shellID: 'shell-1',
        command: 'curl https://example.com/shell',
        status: 'exited',
        exit: 0,
        output: { output: 'https://example.com/output', cursor: 0, size: 0, truncated: false },
        time: { created: 40 },
      },
    ]

    expect(collectThreadLinks(messages).links.map((link) => link.url)).toEqual([
      'https://example.com/notice',
      'https://example.com/prompt',
    ])
  })

  it('reads URL tool arguments and HTTP link results, not text output or local files', () => {
    const message = assistant([
      text('I will fetch the page.'),
      {
        type: 'tool',
        id: 'fetch',
        name: 'webfetch',
        time: { created: 110, ran: 120, completed: 130 },
        state: {
          status: 'completed',
          input: { url: 'https://example.com/page', query: 'not a url' },
          content: [
            { type: 'text', text: 'The page mentions https://example.com/inner' },
            {
              type: 'file',
              uri: 'https://cdn.example.com/asset',
              mime: 'image/png',
              name: 'Asset',
            },
            { type: 'file', uri: 'file:///tmp/chart.png', mime: 'image/png', name: 'chart.png' },
            { type: 'file', uri: 'data:image/png;base64,AAAA', mime: 'image/png' },
          ],
        },
      },
      tool({ status: 'streaming', input: '{"url":"https://example.com/partial' }, 140),
    ])

    expect(collectThreadLinks([message]).links).toEqual([
      { url: 'https://cdn.example.com/asset', label: 'Asset', time: 130 },
      { url: 'https://example.com/page', time: 130 },
    ])
  })

  it('deduplicates normalized URLs, keeps a useful label, and orders by latest sighting', () => {
    const messages: ClaraThreadMessage[] = [
      user('[Docs](https://example.com/docs) and https://example.com', 100),
      assistant(
        [
          tool(
            {
              status: 'completed',
              input: { url: 'https://example.com' },
              content: [{ type: 'text', text: 'ok' }],
            },
            150
          ),
          text('Read [Homepage](https://example.com/) and [Guide](https://example.com/docs/guide)'),
        ],
        200
      ),
    ]

    expect(collectThreadLinks(messages).links).toEqual([
      { url: 'https://example.com/docs/guide', label: 'Guide', time: 200 },
      { url: 'https://example.com/', label: 'Homepage', time: 200 },
      { url: 'https://example.com/docs', label: 'Docs', time: 100 },
    ])
  })

  it('keeps an earlier label when a later link is bare', () => {
    const messages: ClaraThreadMessage[] = [
      user('[Documentation](https://example.com/docs)', 100),
      assistant([text('https://example.com/docs')], 200),
    ]

    expect(collectThreadLinks(messages).links).toEqual([
      { url: 'https://example.com/docs', label: 'Documentation', time: 200 },
    ])
  })

  it('caps the list and flags truncation', () => {
    const content = Array.from(
      { length: 105 },
      (_, index) => `https://example.com/${index + 1}`
    ).join(' ')
    const { links, truncated } = collectThreadLinks([assistant([text(content)])])

    expect(truncated).toBe(true)
    expect(links).toHaveLength(100)
    expect(links[0]?.url).toBe('https://example.com/105')
    expect(links.at(-1)?.url).toBe('https://example.com/6')
  })
})
