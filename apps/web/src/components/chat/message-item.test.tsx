import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import type {
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageModelSelected,
  ClaraThreadMessageShell,
  ClaraThreadMessageSkill,
  ClaraThreadMessageUser,
} from '@clara/api-contract'
import { FindHighlightProvider } from '@/components/chat/find-highlight'
import { MessageItem } from '@/components/chat/message-item'
import type { FindHighlightRange } from '@/features/chat/markdown-find'
import { TOOL_TONE_CLASSES } from '@/features/chat/tool-tone'
import type { PendingPromptState } from '@/features/chat/pending-prompts'
import { buildTranscriptSegments } from '@/features/chat/transcript-search'
import type { Verbosity } from '@/features/chat/verbosity'

function renderMarkup(node: React.ReactNode) {
  return renderToStaticMarkup(<TooltipProvider>{node}</TooltipProvider>)
}

const BASE = { activity: false, debug: false }
const ACTIVITY_ON = { activity: true, debug: false }

function userMessage(text: string): ClaraThreadMessageUser {
  return { id: 'user-1', type: 'user', time: { created: 1 }, text }
}

function assistantMessage(): ClaraThreadMessageAssistant {
  return {
    id: 'assistant-1',
    type: 'assistant',
    time: { created: 2 },
    agent: 'build',
    model: { id: 'openai/gpt-5', providerID: 'openai', modelID: 'gpt-5' },
    content: [
      { type: 'text', text: 'Visible reply' },
      { type: 'reasoning', text: 'Private thinking' },
      {
        id: 'tool-1',
        type: 'tool',
        name: 'read',
        state: {
          status: 'completed',
          input: { path: 'README.md' },
          content: [{ type: 'text', text: 'ok' }],
        },
        time: { created: 3 },
      },
    ],
  }
}

function userMessageWithFile(name: string, data = ''): ClaraThreadMessageUser {
  return {
    id: 'user-1',
    type: 'user',
    time: { created: 1 },
    text: 'see attached',
    files: [{ name, data, mime: 'image/png', source: { type: 'inline' } }],
  }
}

function renderUser(text: string, pending?: PendingPromptState, collapsed = false) {
  return renderMarkup(
    <MessageItem
      message={userMessage(text)}
      streaming={false}
      verbosity={BASE}
      pending={pending}
      collapsed={collapsed}
    />
  )
}

function renderUserUndo(created: number, metadata?: ClaraThreadMessageUser['metadata']) {
  return renderMarkup(
    <MessageItem
      message={{ ...userMessage('take me back'), time: { created }, metadata }}
      streaming={false}
      verbosity={BASE}
      onUndo={() => {}}
    />
  )
}

describe('user message undo', () => {
  it('offers Undo for a just-sent prompt', () => {
    const html = renderUserUndo(Date.now())

    expect(html).toContain('>You<')
    expect(html).toContain('title="Undo sending this message"')
  })

  it('hides Undo once the 30 second window has passed', () => {
    const html = renderUserUndo(Date.now() - 30_001)

    expect(html).not.toContain('Undo sending this message')
  })

  it('never offers Undo for an automation prompt', () => {
    const html = renderUserUndo(Date.now(), { synthetic: true })

    expect(html).toContain('>Automation<')
    expect(html).not.toContain('Undo sending this message')
  })
})

describe('user message markdown', () => {
  it('labels the person as You', () => {
    const html = renderUser('hello')

    expect(html).toContain('>You<')
  })

  it('renders markdown in a saved prompt', () => {
    const html = renderUser('**bold** and `code` with [a link](https://example.com)')

    expect(html).toMatch(/<strong[^>]*>bold<\/strong>/)
    expect(html).toContain('<code')
    expect(html).toContain('href="https://example.com"')
  })

  it('preserves single line breaks in a saved prompt', () => {
    const html = renderUser('first line\nsecond line')

    expect(html).toMatch(/first line<br\s*\/?>\s*second line/)
  })

  it('shows raw HTML-looking prompt text without parsing it', () => {
    const html = renderUser('use <div> here')

    expect(html).toContain('&lt;div&gt;')
  })
})

describe('Codex Guardian reviews', () => {
  function render(message: ClaraThreadMessage, collapsed = false) {
    return renderMarkup(
      <MessageItem message={message} streaming={false} verbosity={BASE} collapsed={collapsed} />
    )
  }

  it('shows the rationale and decision fields in expanded and folded rows', () => {
    const text = JSON.stringify({
      risk_level: 'medium',
      user_authorization: 'high',
      outcome: 'allow',
      rationale: 'Reads local status.',
    })
    const message: ClaraThreadMessageAssistant = {
      ...assistantMessage(),
      model: { id: 'test-model', providerID: 'codex' },
      metadata: { codexGuardian: true },
      content: [{ type: 'text', text }],
    }
    const html = render(message)
    for (const label of [
      'Guardian review',
      'Risk level',
      'Medium',
      'User authorization',
      'High',
      'Outcome',
      'Allow',
      'Reads local status.',
    ]) {
      expect(html).toContain(label)
    }
    expect(html).not.toContain('risk_level')
    expect(render(message, true)).toContain('Reads local status.')
    expect(render({ ...message, metadata: undefined })).toContain('risk_level')
    expect(
      render({ ...message, content: [{ type: 'text', text: 'Review still running' }] })
    ).toContain('Review still running')
  })

  it('shows the action fields and keeps context available to Find in thread', () => {
    const message: ClaraThreadMessageUser = {
      ...userMessage(
        [
          '>>> TRANSCRIPT START',
          'Earlier conversation',
          '>>> TRANSCRIPT END',
          '>>> APPROVAL REQUEST START',
          'Planned action JSON:',
          '{"tool":"shell","command":"git status","cwd":"/project"}',
          '>>> APPROVAL REQUEST END',
        ].join('\n')
      ),
      metadata: { codexGuardian: true },
      origin: { kind: 'automation', label: 'Codex' },
    }
    const html = render(message)
    expect(html).toContain('>Automation<')
    expect(html).toContain('git status')
    expect(html).toContain('Review context')
    expect(html).not.toContain('Earlier conversation')
    expect(
      buildTranscriptSegments([{ type: 'message', key: message.id, message }], { verbosity: BASE })
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'git status' }),
        expect.objectContaining({ text: 'Earlier conversation' }),
      ])
    )
  })
})

describe('message speech control', () => {
  it('offers speech on assistant replies and leaves user messages alone', () => {
    const speech = { speaking: false, onToggle: () => {} }
    const assistant = renderMarkup(
      <MessageItem
        message={assistantMessage()}
        streaming={false}
        verbosity={BASE}
        speech={speech}
      />
    )
    expect(assistant).toContain('title="Speak message"')

    const user = renderMarkup(
      <MessageItem
        message={userMessage('hello')}
        streaming={false}
        verbosity={BASE}
        speech={speech}
      />
    )
    expect(user).not.toContain('Speak message')
  })
})

describe('message row layout', () => {
  it.each([
    ['waiting', 'Waiting for agent', false],
    ['waiting', 'Waiting for agent', true],
    ['queued', 'Queued', false],
    ['queued', 'Queued', true],
  ] as const)('labels a %s prompt as %s when collapsed is %s', (state, label, collapsed) => {
    const html = renderUser('Hold on', state, collapsed)

    expect(html).toContain('aria-busy="true"')
    expect(html).toContain(`>${label}</span>`)
    expect(html).toContain('clara-pending-content')
    expect(html).toContain('clara-pending-bar')
    expect(html).toContain('clara-typing-dot')
    expect(html).not.toContain('<time')
  })

  it.each([true, false])('labels a draft without motion when collapsed is %s', (collapsed) => {
    const html = renderUser('Later', 'draft', collapsed)

    expect(html).toContain('>Draft</span>')
    expect(html).toContain('clara-pending-content')
    expect(html).not.toContain('aria-busy')
    expect(html).not.toContain('clara-pending-bar')
    expect(html).not.toContain('clara-typing-dot')
  })

  it('shows the time and no pending style once the agent has the prompt', () => {
    const html = renderUser('Done')

    expect(html).toContain('<time')
    expect(html).not.toContain('clara-pending')
  })

  it('covers the whole line with its collapse trigger, not the message text', () => {
    const html = renderMarkup(
      <MessageItem
        message={userMessage('short')}
        streaming={false}
        verbosity={BASE}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(html).toMatch(/<button[^>]*class="[^"]*\babsolute\b[^"]*"/)
  })

  it('shows the summary above the sender and time in a collapsed user row', () => {
    const html = renderMarkup(
      <MessageItem
        message={userMessage('first line\nsecond line')}
        streaming={false}
        verbosity={BASE}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(html).toContain('1970-01-01T00:00:00.001Z')
    expect(html).not.toContain('second line')
    expect(html.indexOf('first line')).toBeGreaterThan(-1)
    expect(html.indexOf('first line')).toBeLessThan(html.indexOf('>You<'))
    expect(html).toContain('…')
  })

  it('leaves a complete one-line summary unmarked', () => {
    const html = renderMarkup(
      <MessageItem
        message={userMessage('One complete line')}
        streaming={false}
        verbosity={BASE}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(html).toContain('One complete line')
    expect(html).not.toContain('…')
  })

  it('does not double an ellipsis the first line already ends with', () => {
    const html = renderMarkup(
      <MessageItem
        message={userMessage('Still working…\nMore to say')}
        streaming={false}
        verbosity={BASE}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(html).not.toContain('More to say')
    expect(html.match(/…/g)).toHaveLength(1)
  })

  it('marks a shell command with more lines and ignores hidden output', () => {
    const shell = (command: string): ClaraThreadMessageShell => ({
      id: 'shell-1',
      type: 'shell',
      shellID: 'shell-1',
      command,
      status: 'exited',
      time: { created: 1 },
      output: { output: 'later output', cursor: 0, size: 0, truncated: false },
    })
    const multiline = renderMarkup(
      <MessageItem
        message={shell('echo first\necho second')}
        streaming={false}
        verbosity={BASE}
        collapsed
        onToggle={() => {}}
      />
    )
    const single = renderMarkup(
      <MessageItem
        message={shell('echo first')}
        streaming={false}
        verbosity={BASE}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(multiline).not.toContain('echo second')
    expect(multiline).toContain('…')
    expect(single).not.toContain('…')
  })

  it('marks a heading when more prose follows it', () => {
    const html = renderMarkup(
      <MessageItem
        message={userMessage('## Fixed parser\n\nThe rest of the message')}
        streaming={false}
        verbosity={BASE}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(html).not.toContain('The rest of the message')
    expect(html).toMatch(/Fixed parser(?:<\/[^>]+>)*<span aria-hidden="true">…<\/span>/)
  })

  it.each(['user', 'assistant'] as const)(
    'renders inline Markdown in a collapsed %s summary',
    (type) => {
      const text = '## **Fixed** the `parser`, see [docs](https://example.com)'
      const html = renderMarkup(
        <MessageItem
          message={
            type === 'user'
              ? userMessage(text)
              : { ...assistantMessage(), content: [{ type: 'text', text }] }
          }
          streaming={false}
          verbosity={BASE}
          collapsed
          onToggle={() => {}}
        />
      )

      expect(html).toContain('<span class="markdown markdown-inline">')
      expect(html).toMatch(/<strong[^>]*>Fixed<\/strong> the <code/)
      expect(html).toContain('markdown-inline-code')
      expect(html).toContain('>parser</code>, see docs</span></p>')
      expect(html).not.toMatch(/<h2|<a |##|\*\*/)
    }
  )

  it('ends the dropped prose before the activity line of a collapsed reply', () => {
    const html = renderMarkup(
      <MessageItem
        message={{
          ...assistantMessage(),
          content: [
            { type: 'text', text: '## Heading\n\nMore prose' },
            {
              id: 'tool-1',
              type: 'tool',
              name: 'grep',
              state: {
                status: 'completed',
                input: { pattern: 'first' },
                content: [{ type: 'text', text: 'ok' }],
              },
              time: { created: 3 },
            },
          ],
        }}
        streaming={false}
        verbosity={ACTIVITY_ON}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(html).not.toContain('More prose')
    const heading = html.indexOf('Heading')
    const marker = html.indexOf('…')
    const activity = html.indexOf('grep')
    expect(heading).toBeGreaterThan(-1)
    expect(marker).toBeGreaterThan(heading)
    expect(activity).toBeGreaterThan(marker)
  })

  it('keeps Markdown characters in a collapsed tool call literal', () => {
    const html = renderMarkup(
      <MessageItem
        message={{
          ...assistantMessage(),
          content: [
            {
              id: 'tool-1',
              type: 'tool',
              name: 'glob',
              state: {
                status: 'completed',
                input: { pattern: '**/*.ts, **/*.tsx' },
                content: [{ type: 'text', text: 'ok' }],
              },
              time: { created: 3 },
            },
          ],
        }}
        streaming={false}
        verbosity={ACTIVITY_ON}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(html).toContain('glob</span> **/*.ts, **/*.tsx')
  })

  it('keeps the model but not the agent under a collapsed assistant row', () => {
    const html = renderMarkup(
      <MessageItem
        message={assistantMessage()}
        streaming={false}
        verbosity={BASE}
        collapsed
        modelName={() => 'GPT-5'}
        onToggle={() => {}}
      />
    )

    expect(html).toContain('>GPT-5<')
    expect(html).not.toContain('build')
    expect(html).not.toContain('openai/gpt-5')
    expect(html).toContain('aria-label="Expand GPT-5 message"')
    expect(html).toContain('1970-01-01T00:00:00.002Z')
    expect(html).toContain('Visible reply')
  })

  it('keeps the model and agent in an expanded assistant row', () => {
    const html = renderMarkup(
      <MessageItem
        message={assistantMessage()}
        streaming={false}
        verbosity={BASE}
        modelName={() => 'GPT-5'}
        onToggle={() => {}}
      />
    )

    expect(html).toContain('GPT-5')
    expect(html).toContain('build')
    expect(html).toContain('Visible reply')
  })

  it('names Automation instead of You under a collapsed automation summary', () => {
    const html = renderMarkup(
      <MessageItem
        message={{
          ...userMessage('Automated check'),
          metadata: { synthetic: true },
        }}
        streaming={false}
        verbosity={BASE}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(html).not.toContain('>You<')
    expect(html).toContain('Automation')
    expect(html).toContain('Automated check')
    expect(html).not.toContain('border-primary')
  })

  it('names the agent that sent a prompt', () => {
    const html = renderMarkup(
      <MessageItem
        message={{
          ...userMessage('Review this'),
          origin: { kind: 'agent', label: 'reviewer' },
        }}
        streaming={false}
        verbosity={BASE}
        onToggle={() => {}}
      />
    )

    expect(html).toContain('>Agent<')
    expect(html).toContain('reviewer')
    expect(html).not.toContain('border-primary')
  })

  it('sums several tool calls by colored verb in a collapsed reply', () => {
    const message: ClaraThreadMessageAssistant = {
      ...assistantMessage(),
      content: [
        {
          id: 'tool-grep',
          type: 'tool',
          name: 'grep',
          state: {
            status: 'completed',
            input: {
              pattern: 'find',
              path: '/home/jet/Projects/clara/docs/features/capabilities.md',
            },
            content: [{ type: 'text', text: 'ok' }],
          },
          time: { created: 3 },
        },
        {
          id: 'tool-shell',
          type: 'tool',
          name: 'shell',
          state: {
            status: 'completed',
            input: { command: 'git status --short && rig session start....' },
            content: [{ type: 'text', text: 'ok' }],
          },
          time: { created: 4 },
        },
        {
          id: 'tool-shell-2',
          type: 'tool',
          name: 'shell',
          state: {
            status: 'completed',
            input: { command: 'git status' },
            content: [{ type: 'text', text: 'ok' }],
          },
          time: { created: 5 },
        },
      ],
    }
    const html = renderMarkup(
      <MessageItem
        message={message}
        streaming={false}
        verbosity={ACTIVITY_ON}
        collapsed
        directory="/home/jet/Projects/clara"
        onToggle={() => {}}
      />
    )

    expect(html).toContain(
      `<span class="opacity-80 ${TOOL_TONE_CLASSES.look}">grep</span>, <span class="opacity-80 ${TOOL_TONE_CLASSES.command}">shell ×2</span>`
    )
    expect(html).not.toContain('capabilities.md')
    expect(html).not.toContain('git status')

    const single = renderMarkup(
      <MessageItem
        message={{ ...message, content: message.content.slice(0, 1) }}
        streaming={false}
        verbosity={ACTIVITY_ON}
        collapsed
        directory="/home/jet/Projects/clara"
        onToggle={() => {}}
      />
    )

    expect(single).toContain(
      `<span class="opacity-80 ${TOOL_TONE_CLASSES.look}">grep</span> docs/features/capabilities.md`
    )

    const withText = renderMarkup(
      <MessageItem
        message={{
          ...message,
          content: [{ type: 'text', text: 'Checking the tree' }, ...message.content],
        }}
        streaming={false}
        verbosity={ACTIVITY_ON}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(withText.indexOf('Checking the tree')).toBeGreaterThan(-1)
    expect(withText.indexOf('Checking the tree')).toBeLessThan(withText.indexOf('shell ×2'))
  })
})

describe('commands', () => {
  const message: ClaraThreadMessageUser = {
    ...userMessage('/review for **web**'),
    metadata: { command: { name: 'review', arguments: 'for **web**' } },
  }

  it.each([false, true])(
    'sets the name apart from its arguments when collapsed is %s',
    (collapsed) => {
      const html = renderMarkup(
        <MessageItem
          message={message}
          streaming={false}
          verbosity={BASE}
          collapsed={collapsed}
          onToggle={() => {}}
        />
      )
      expect(html).toContain('data-slot="badge"')
      expect(html).toContain('/review</span>')
      expect(html).toMatch(/<strong[^>]*>web<\/strong>/)
    }
  )

  it('highlights find matches in the name and the arguments', () => {
    const segments = buildTranscriptSegments(
      [{ type: 'message', key: 'message:user-1', message }],
      { verbosity: BASE }
    )
    expect(segments.map((segment) => segment.text)).toEqual(['/review', 'for web'])
    const ranges = new Map<string, FindHighlightRange[]>(
      segments.map((segment) => [segment.id, [{ id: segment.id, start: 0, end: 3 }]])
    )
    const html = renderMarkup(
      <FindHighlightProvider ranges={ranges} currentMatchID={null} reveal={null}>
        <MessageItem message={message} streaming={false} verbosity={BASE} />
      </FindHighlightProvider>
    )
    for (const segment of segments) expect(html).toContain(`data-find-match="${segment.id}"`)
  })
})

describe('system notices', () => {
  it('lets a skill notice expand to its instructions', () => {
    const skill = (text: string) =>
      renderMarkup(
        <MessageItem
          message={{
            id: 'skill-1',
            type: 'skill',
            time: { created: 1 },
            skill: 'review',
            name: 'review',
            text,
          }}
          streaming={false}
          verbosity={ACTIVITY_ON}
        />
      )
    expect(skill('# Review')).toContain('Expand Skill message')
    expect(skill('')).not.toContain('Expand Skill message')
  })

  it('renders a skill notice as a transcript row', () => {
    const message: ClaraThreadMessageSkill = {
      id: 'skill-1',
      type: 'skill',
      time: { created: 1 },
      skill: 'review',
      name: 'review',
      text: '',
    }
    const html = renderMarkup(
      <MessageItem message={message} streaming={false} verbosity={ACTIVITY_ON} />
    )

    expect(html).toContain('Skill')
    expect(html).toContain('Skill review activated')
    expect(html).not.toContain('italic')
  })
})

describe('model names', () => {
  it('shows the catalog model name in the assistant footer', () => {
    const html = renderMarkup(
      <MessageItem
        message={assistantMessage()}
        streaming={false}
        verbosity={BASE}
        modelName={() => 'GPT-5'}
      />
    )

    expect(html).toContain('GPT-5')
    expect(html).not.toContain('openai/gpt-5')
  })

  it('keeps the model id in the assistant footer when no catalog name is available', () => {
    const html = renderMarkup(
      <MessageItem message={assistantMessage()} streaming={false} verbosity={BASE} />
    )

    expect(html).toContain('openai/gpt-5')
  })

  it('shows the catalog model name in a model-switched row', () => {
    const message: ClaraThreadMessageModelSelected = {
      id: 'model-1',
      type: 'model-switched',
      time: { created: 1 },
      model: { id: 'gpt-5', providerID: 'openai' },
    }
    const html = renderMarkup(
      <MessageItem
        message={message}
        streaming={false}
        verbosity={ACTIVITY_ON}
        modelName={(model) => (model.id === 'gpt-5' ? 'GPT-5' : model.id)}
      />
    )

    expect(html).toContain('Model switched to GPT-5')
  })
})

describe('assistant verbosity', () => {
  it('always shows text with Activity off', () => {
    const html = renderMarkup(
      <MessageItem message={assistantMessage()} streaming={false} verbosity={BASE} />
    )

    expect(html).toContain('Visible reply')
    expect(html).not.toContain('Private thinking')
    expect(html).not.toContain('data-tool-call="tool-1"')
  })

  it('adds reasoning and tool cards at Activity', () => {
    const html = renderMarkup(
      <MessageItem message={assistantMessage()} streaming={false} verbosity={ACTIVITY_ON} />
    )

    expect(html).toContain('Visible reply')
    expect(html).toContain('Thinking')
    expect(html).toContain('data-tool-call="tool-1"')
  })
})

describe('user message attachments', () => {
  it('caps a long attachment name instead of widening the transcript', () => {
    const name = `${'a'.repeat(120)}.png`
    const html = renderMarkup(
      <MessageItem message={userMessageWithFile(name)} streaming={false} verbosity={BASE} />
    )

    expect(html).toContain('max-w-full')
    expect(html).toMatch(/<span class="[^"]*truncate[^"]*">[^<]*\.png<\/span>/)
    expect(html).toContain(`title="${name}"`)
  })

  it('uses an image attachment as a hover preview trigger', () => {
    const image = renderMarkup(
      <MessageItem
        message={userMessageWithFile('shot.png', 'AQID')}
        streaming={false}
        verbosity={BASE}
      />
    )
    const plain = renderMarkup(
      <MessageItem message={userMessageWithFile('shot.png')} streaming={false} verbosity={BASE} />
    )

    const trigger = /<span[^>]*data-slot="hover-card-trigger"[^>]*data-state="closed"[^>]*>/
    expect(image).toMatch(trigger)
    expect(plain).not.toMatch(trigger)
  })
})

function findRange(text: string, query: string, id: string, current = false): FindHighlightRange {
  const start = text.indexOf(query)
  if (start < 0) throw new Error(`missing query ${query}`)
  return { id, start, end: start + query.length, ...(current ? { current: true } : {}) }
}

function renderWithFind(
  message: ClaraThreadMessage,
  ranges: ReadonlyMap<string, readonly FindHighlightRange[]>,
  options: { verbosity?: Verbosity; currentMatchID?: string | null } = {}
) {
  return renderMarkup(
    <FindHighlightProvider
      ranges={ranges}
      currentMatchID={options.currentMatchID ?? null}
      reveal={null}
    >
      <MessageItem message={message} streaming={false} verbosity={options.verbosity ?? BASE} />
    </FindHighlightProvider>
  )
}

describe('message find highlights', () => {
  it('highlights user markdown blocks by message id', () => {
    const text = 'Find target here'
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      ['user-1:text:b0', [findRange(text, 'target', 'user-hit', true)]],
    ])

    const html = renderWithFind(userMessage(text), ranges, { currentMatchID: 'user-hit' })

    expect(html).toMatch(
      /<mark[^>]*data-find-match="user-hit"[^>]*data-find-segment="user-1:text:b0"[^>]*data-find-current="true"[^>]*>target<\/mark>/
    )
  })

  it('highlights assistant text parts by content index', () => {
    const message = assistantMessage()
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      ['assistant-1:text:0:b0', [findRange('Visible reply', 'reply', 'text-hit')]],
    ])

    const html = renderWithFind(message, ranges)

    expect(html).toMatch(
      /<mark[^>]*data-find-match="text-hit"[^>]*data-find-segment="assistant-1:text:0:b0"[^>]*data-find-current="false"[^>]*>reply<\/mark>/
    )
  })

  it('highlights assistant error messages and hints', () => {
    const message: ClaraThreadMessageAssistant = {
      ...assistantMessage(),
      id: 'assistant-error',
      content: [{ type: 'text', text: 'Still here' }],
      error: { type: 'provider.auth', message: 'Bad credentials', status: 401 },
    }
    const hint = 'Check this provider’s credentials, or switch to another model.'
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      ['assistant-error:error', [findRange('Bad credentials', 'credentials', 'error-hit', true)]],
      ['assistant-error:error-hint', [findRange(hint, 'switch to another model', 'hint-hit')]],
    ])

    const html = renderWithFind(message, ranges)

    expect(html).toMatch(
      /<mark[^>]*data-find-match="error-hit"[^>]*data-find-segment="assistant-error:error"[^>]*data-find-current="true"[^>]*>credentials<\/mark>/
    )
    expect(html).toMatch(
      /<mark[^>]*data-find-match="hint-hit"[^>]*data-find-segment="assistant-error:error-hint"[^>]*data-find-current="false"[^>]*>switch to another model<\/mark>/
    )
  })

  it('highlights error tool input and error text with tool segment ids', () => {
    const input = { path: 'README.md' }
    const message: ClaraThreadMessageAssistant = {
      ...assistantMessage(),
      id: 'assistant-tool',
      content: [
        {
          id: 'tool-1',
          type: 'tool',
          name: 'read',
          state: {
            status: 'error',
            input,
            error: { type: 'tool', message: 'Missing file' },
          },
          time: { created: 3 },
        },
      ],
    }
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      [
        'assistant-tool:tool:tool-1:detail:0',
        [findRange(input.path, 'README.md', 'tool-input', true)],
      ],
      ['assistant-tool:tool:tool-1:error', [findRange('Missing file', 'Missing', 'tool-error')]],
    ])

    const html = renderWithFind(message, ranges, {
      verbosity: ACTIVITY_ON,
      currentMatchID: 'tool-input',
    })

    expect(html).toMatch(
      /<mark[^>]*data-find-match="tool-input"[^>]*data-find-segment="assistant-tool:tool:tool-1:detail:0"[^>]*data-find-current="true"[^>]*>README\.md<\/mark>/
    )
    expect(html).toMatch(
      /<mark[^>]*data-find-match="tool-error"[^>]*data-find-segment="assistant-tool:tool:tool-1:error"[^>]*data-find-current="false"[^>]*>Missing<\/mark>/
    )
  })

  it('highlights shell command and output with shell segment ids', () => {
    const message: ClaraThreadMessageShell = {
      id: 'shell-1',
      type: 'shell',
      shellID: 'shell-1',
      command: 'echo needle',
      status: 'exited',
      time: { created: 1 },
      output: { output: 'needle output', cursor: 0, size: 0, truncated: false },
    }
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      ['shell-1:command', [findRange('echo needle', 'needle', 'command-hit')]],
      ['shell-1:output', [findRange('needle output', 'needle', 'output-hit', true)]],
    ])

    const html = renderWithFind(message, ranges, {
      verbosity: ACTIVITY_ON,
      currentMatchID: 'output-hit',
    })

    expect(html).toMatch(
      /<mark[^>]*data-find-match="command-hit"[^>]*data-find-segment="shell-1:command"[^>]*data-find-current="false"[^>]*>needle<\/mark>/
    )
    expect(html).toMatch(
      /<pre[^>]*text-caption[^>]*whitespace-pre-wrap p-2 font-mono leading-normal[^>]*>.*?<mark[^>]*data-find-match="output-hit"[^>]*data-find-segment="shell-1:output"[^>]*data-find-current="true"[^>]*>needle<\/mark> output/s
    )
    expect(html.match(/<mark/g)).toHaveLength(2)
  })
})

describe('message cost telemetry', () => {
  const message: ClaraThreadMessageAssistant = {
    ...assistantMessage(),
    content: [{ type: 'text', text: 'Visible reply' }],
    cost: 0,
    tokens: { input: 100, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
  }

  it('hides an unavailable cost', () => {
    const html = renderMarkup(
      <MessageItem
        message={message}
        streaming={false}
        verbosity={BASE}
        collapsed={false}
        displayCost={{ status: 'unavailable' }}
      />
    )

    expect(html).toContain('Visible reply')
    expect(html).not.toContain('Unavailable')
    expect(html).not.toContain('$')
  })

  it('shows an estimated zero cost', () => {
    const html = renderMarkup(
      <MessageItem
        message={message}
        streaming={false}
        verbosity={BASE}
        collapsed={false}
        displayCost={{ status: 'estimated', value: 0 }}
      />
    )

    expect(html).toContain('~$0.00')
  })
})
