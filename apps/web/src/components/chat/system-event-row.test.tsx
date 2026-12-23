import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { SystemEventRow } from '@/components/chat/system-event-row'
import type { SystemEvent } from '@/features/chat/system-events'

function renderMarkup(node: React.ReactNode) {
  return renderToStaticMarkup(<TooltipProvider>{node}</TooltipProvider>)
}

function event(overrides: Partial<SystemEvent> = {}): SystemEvent {
  return {
    id: 'event-1',
    kind: 'location-switched',
    title: 'Navigation',
    message: 'Location changed to /workspace/clara',
    time: 1,
    ...overrides,
  }
}

describe('SystemEventRow', () => {
  it('prefixes the summary with the category and message', () => {
    const html = renderMarkup(<SystemEventRow event={event()} />)

    expect(html).toContain('Navigation')
    expect(html).toContain('Location changed to /workspace/clara')
    expect(html.indexOf('Navigation')).toBeLessThan(
      html.indexOf('Location changed to /workspace/clara')
    )
  })

  it('uses the message row chrome instead of dividers', () => {
    const html = renderMarkup(<SystemEventRow event={event()} />)

    expect(html).not.toContain('h-px')
    expect(html).not.toContain('max-w-[min(34rem,80%)]')
  })

  it('folds a multi-line reminder behind its first-line preview', () => {
    const html = renderMarkup(
      <SystemEventRow
        event={event({
          id: 'reminder-1',
          kind: 'system-reminder',
          title: 'Announcement',
          message: 'You are in Plan mode.\nWait for the plan handoff.',
        })}
      />
    )

    expect(html).toContain('You are in Plan mode.')
    expect(html).toContain('aria-label="Expand Announcement message"')
    expect(html).not.toContain('Wait for the plan handoff.')
  })

  it('prefixes a confirmation summary with its category chip instead of You', () => {
    const html = renderMarkup(
      <SystemEventRow
        event={event({
          id: 'confirmation-1',
          kind: 'build-start',
          title: 'Confirmation',
          message: 'User confirmed. Starting work.',
          actor: 'user',
          preview: 'Confirmed. Start Work',
        })}
      />
    )

    expect(html).not.toContain('>You<')
    expect(html).toContain('Confirmation')
    expect(html).toContain('Confirmed. Start Work')
    expect(html.indexOf('Confirmation')).toBeLessThan(html.indexOf('Confirmed. Start Work'))
    expect(html).toContain('bg-primary')
    expect(html).not.toContain('User confirmed. Starting work.')
    expect(html).not.toContain('aria-label="Expand')
  })

  it('renders a collapsed question answer with its chip prefix and folds its detail', () => {
    const html = renderMarkup(
      <SystemEventRow
        event={event({
          id: 'question-1',
          kind: 'question-answer',
          title: 'Questions',
          message: 'Answered 2 questions.',
          actor: 'user',
          preview: 'Answered 2 questions.',
          detail: 'Q: Which runtime?\nA: Bun',
        })}
      />
    )

    expect(html).not.toContain('>You<')
    expect(html).toContain('Questions')
    expect(html.indexOf('Questions')).toBeLessThan(html.indexOf('Answered 2 questions.'))
    expect(html).toContain('Answered 2 questions.')
    expect(html).toContain('bg-primary')
    expect(html).toContain('aria-label="Expand You message"')
    expect(html).not.toContain('Q: Which runtime?')
  })
})
