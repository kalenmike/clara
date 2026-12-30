import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { MessageRow } from '@/components/chat/message-row'

const state = vi.hoisted(() => ({ touch: false }))

vi.mock('@/hooks/use-is-touch-device', () => ({
  useIsTouchDevice: () => state.touch,
}))

beforeEach(() => {
  state.touch = false
})

describe('MessageRow', () => {
  it.each([
    [true, '5m'],
    [false, '5 minutes ago'],
  ])('shows only the relative time when collapsed is %s', (collapsed, label) => {
    const timestamp = Date.now() - 5 * 60_000
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <MessageRow sender="You" timestamp={timestamp} collapsed={collapsed} preview="hello">
          hello
        </MessageRow>
      </TooltipProvider>
    )

    expect(html).toContain(`>${label}</time>`)
    expect(html).toContain(`dateTime="${new Date(timestamp).toISOString()}"`)
    if (collapsed) {
      expect(html).toContain('thread-message-content"><p data-slot="typography-text"')
      expect(html).toContain('truncate pb-1.5')
    }
  })

  it('scales the expanded body without wrapping the sender line', () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <MessageRow sender="You" timestamp={1} collapsed={false} preview="hello">
          hello
        </MessageRow>
      </TooltipProvider>
    )

    expect(html).toMatch(/class="[^"]*text-body[^"]*thread-message-content pb-3 leading-relaxed/)
  })
})

describe('MessageRow rail', () => {
  function renderRow(props: Partial<React.ComponentProps<typeof MessageRow>>) {
    return renderToStaticMarkup(
      <TooltipProvider>
        <MessageRow sender="You" timestamp={1} collapsed preview="hello" {...props}>
          hello
        </MessageRow>
      </TooltipProvider>
    )
  }
  const actions = { onFork: () => {}, onForward: () => {}, canFork: true, canForward: true }

  it('ends the actions with a separator and the fold control', () => {
    const html = renderRow({ actions, onToggle: () => {} })
    const order = [
      'title="Fork from this message"',
      'title="Forward this message to a new thread"',
      'data-slot="separator"',
      'title="Expand message"',
    ].map((marker) => html.indexOf(marker))

    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it.each([true, false])(
    'pins the bottom-right action strip within the row when collapsed is %s',
    (collapsed) => {
      const html = renderRow({ actions, collapsed, onToggle: () => {} })

      expect(html).toContain('pointer-events-none absolute inset-0 z-10 flex flex-col justify-end')
      expect(html).toContain('sticky bottom-0 flex justify-end px-2 pb-2 sm:px-4')
      expect(html).not.toContain('absolute right-2 bottom-2')
      expect(html).not.toContain('absolute right-2 bottom-0')
    }
  )

  it('points the fold caret up while expanded', () => {
    expect(renderRow({ collapsed: false, onToggle: () => {} })).toContain('-rotate-90')
    expect(renderRow({ collapsed: true, onToggle: () => {} })).not.toContain('rotate-90')
  })

  it('shows the fold control alone on a row without actions', () => {
    const html = renderRow({ collapsed: false, onToggle: () => {} })

    expect(html).toContain('title="Collapse message"')
    expect(html).not.toContain('data-slot="separator"')
  })

  it('offers starring alone on a row without other actions', () => {
    const html = renderRow({ collapsible: false, star: { starred: false, onToggle: () => {} } })

    expect(html).toContain('title="Star message"')
    expect(html).toContain('aria-label="Message actions"')
    expect(html).not.toContain('Forward this message')
    expect(html).not.toContain('>Starred</span>')
  })

  it('marks a starred row without hovering', () => {
    const html = renderRow({ actions, star: { starred: true, onToggle: () => {} } })

    expect(html).toContain('title="Unstar message"')
    expect(html).toContain('>Starred</span>')
  })

  it('has no fold control on a static row', () => {
    expect(renderRow({ collapsible: false, onToggle: () => {} })).not.toContain('Expand message')
  })

  it('offers play and stop for a speakable row', () => {
    const idle = renderRow({ speech: { speaking: false, onToggle: () => {} } })
    expect(idle).toContain('title="Speak message"')
    expect(idle).toContain('aria-pressed="false"')
    expect(idle).toContain('Speak message')
    expect(idle).toContain('aria-label="Message actions"')

    const speaking = renderRow({ speech: { speaking: true, onToggle: () => {} } })
    expect(speaking).toContain('title="Stop speaking"')
    expect(speaking).toContain('aria-pressed="true"')
    expect(speaking).toContain('Stop speaking')
  })

  it('keeps the speech control out of rows without speech', () => {
    expect(renderRow({ actions })).not.toContain('Speak message')
    expect(renderRow({ actions })).not.toContain('Stop speaking')
  })

  it('keeps the actions menu available on touch at every width', () => {
    state.touch = true
    const html = renderRow({ actions, onToggle: () => {} })
    const menu = html.match(/<div class="([^"]*)"><button[^>]*aria-label="Message actions"/)?.[1]

    expect(menu).not.toContain('md:hidden')
    expect(html).toContain('sticky bottom-0 flex justify-end px-2 pb-2 sm:px-4')
    expect(html).not.toContain('title="Fork from this message"')
    expect(html).toContain('thread-message-content pointer-events-auto')
  })

  it('uses the hover rail and narrow overflow menu with a fine pointer', () => {
    const html = renderRow({ actions, onToggle: () => {} })
    const menu = html.match(/<div class="([^"]*)"><button[^>]*aria-label="Message actions"/)?.[1]

    expect(menu).toContain('md:hidden')
    expect(html).toContain('title="Fork from this message"')
    expect(html).not.toContain('thread-message-content pointer-events-auto')
  })
})

describe('MessageRow footer', () => {
  function renderRow(props: Partial<React.ComponentProps<typeof MessageRow>>) {
    return renderToStaticMarkup(
      <TooltipProvider>
        <MessageRow sender="GPT-5" timestamp={Date.now()} collapsed={false} preview="" {...props}>
          body text
        </MessageRow>
      </TooltipProvider>
    )
  }

  it('lists the sender, details, and time under the content', () => {
    const html = renderRow({ details: ['build', undefined, '4 in · 1.1K out'] })
    const text = html.replace(/<[^>]+>/g, '')

    expect(text).toBe('body textGPT-5 · build · 4 in · 1.1K out · this minute')
  })

  it('keeps only the sender and a short time while folded', () => {
    const html = renderRow({
      collapsed: true,
      preview: 'summary',
      timestamp: Date.now() - 43 * 60_000,
      details: ['build', '4 in · 1.1K out'],
    })

    expect(html.replace(/<[^>]+>/g, '')).toBe('summaryGPT-5 · 43m')
    expect(html).toContain('lowercase')
  })

  it('marks only what the person said with the accent border', () => {
    const userRow = renderRow({ fromUser: true })
    expect(userRow).toContain('border-primary')
    expect(userRow).not.toContain('border-left-color')
    expect(renderRow({})).not.toContain('border-primary')
  })
})
