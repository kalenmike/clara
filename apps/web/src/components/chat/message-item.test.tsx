import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type {
  ClaraSessionMessageAssistant,
  ClaraSessionMessageModelSelected,
  ClaraSessionMessageSkill,
  ClaraSessionMessageUser,
} from '@clara/api-contract'
import { MessageItem } from '@/components/chat/message-item'

const FOCUS_ONLY = { focus: true, activity: false, debug: false }
const ACTIVITY_ON = { focus: true, activity: true, debug: false }

function userMessage(text: string): ClaraSessionMessageUser {
  return { id: 'user-1', type: 'user', time: { created: 1 }, text }
}

function assistantMessage(): ClaraSessionMessageAssistant {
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

function userMessageWithFile(name: string): ClaraSessionMessageUser {
  return {
    id: 'user-1',
    type: 'user',
    time: { created: 1 },
    text: 'see attached',
    files: [{ name, data: '', mime: 'image/png', source: { type: 'inline' } }],
  }
}

function renderUser(text: string, pending = false) {
  return renderToStaticMarkup(
    <MessageItem
      message={userMessage(text)}
      streaming={false}
      verbosity={FOCUS_ONLY}
      pending={pending}
    />
  )
}

function renderUserUndo(created: number, metadata?: ClaraSessionMessageUser['metadata']) {
  return renderToStaticMarkup(
    <MessageItem
      message={{ ...userMessage('take me back'), time: { created }, metadata }}
      streaming={false}
      verbosity={FOCUS_ONLY}
      onUndo={() => {}}
    />
  )
}

describe('user message undo', () => {
  it('offers Undo beside You for a just-sent prompt', () => {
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

    expect(html).toContain('<strong>bold</strong>')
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

describe('message row layout', () => {
  it('marks a prompt the agent has not received yet as pending', () => {
    const html = renderUser('Still waiting', true)

    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('clara-pending-message')
  })

  it('spans the row with its collapse trigger, not the message text', () => {
    const html = renderToStaticMarkup(
      <MessageItem
        message={userMessage('short')}
        streaming={false}
        verbosity={FOCUS_ONLY}
        collapsed
        onToggle={() => {}}
      />
    )

    expect(html).toMatch(/<button[^>]*class="[^"]*\bw-full\b[^"]*"/)
  })
})

describe('system notices', () => {
  it('renders a skill notice as a transcript row', () => {
    const message: ClaraSessionMessageSkill = {
      id: 'skill-1',
      type: 'skill',
      time: { created: 1 },
      skill: 'review',
      name: 'review',
      text: '',
    }
    const html = renderToStaticMarkup(
      <MessageItem message={message} streaming={false} verbosity={ACTIVITY_ON} />
    )

    expect(html).toContain('Skill')
    expect(html).toContain('Skill review activated')
    expect(html).not.toContain('italic')
  })
})

describe('model names', () => {
  it('shows the catalog model name in the assistant header', () => {
    const html = renderToStaticMarkup(
      <MessageItem
        message={assistantMessage()}
        streaming={false}
        verbosity={FOCUS_ONLY}
        modelName={() => 'GPT-5'}
      />
    )

    expect(html).toContain('GPT-5')
    expect(html).not.toContain('openai/gpt-5')
  })

  it('keeps the model id in the assistant header when no catalog name is available', () => {
    const html = renderToStaticMarkup(
      <MessageItem message={assistantMessage()} streaming={false} verbosity={FOCUS_ONLY} />
    )

    expect(html).toContain('openai/gpt-5')
  })

  it('shows the catalog model name in a model-switched row', () => {
    const message: ClaraSessionMessageModelSelected = {
      id: 'model-1',
      type: 'model-switched',
      time: { created: 1 },
      model: { id: 'gpt-5', providerID: 'openai' },
    }
    const html = renderToStaticMarkup(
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
  it('shows only text at Focus', () => {
    const html = renderToStaticMarkup(
      <MessageItem message={assistantMessage()} streaming={false} verbosity={FOCUS_ONLY} />
    )

    expect(html).toContain('Visible reply')
    expect(html).not.toContain('Private thinking')
    expect(html).not.toContain('read')
  })

  it('adds reasoning and tool cards at Activity', () => {
    const html = renderToStaticMarkup(
      <MessageItem message={assistantMessage()} streaming={false} verbosity={ACTIVITY_ON} />
    )

    expect(html).toContain('Visible reply')
    expect(html).toContain('Thinking')
    expect(html).toContain('read')
  })
})

describe('user message attachments', () => {
  it('caps a long attachment name instead of widening the transcript', () => {
    const name = `${'a'.repeat(120)}.png`
    const html = renderToStaticMarkup(
      <MessageItem message={userMessageWithFile(name)} streaming={false} verbosity={FOCUS_ONLY} />
    )

    expect(html).toContain('max-w-full')
    expect(html).toMatch(/<span class="[^"]*truncate[^"]*">[^<]*\.png<\/span>/)
    expect(html).toContain(`title="${name}"`)
  })
})
