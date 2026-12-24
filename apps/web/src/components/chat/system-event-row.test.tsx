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
  it('shows the message above its category', () => {
    const html = renderMarkup(<SystemEventRow event={event()} />)

    expect(html).toContain('Navigation')
    expect(html).toContain('Location changed to /workspace/clara')
    expect(html).not.toContain('…')
    expect(html.indexOf('Location changed to /workspace/clara')).toBeLessThan(
      html.indexOf('Navigation')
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
    expect(html).toContain('<span aria-hidden="true">…</span>')
    expect(html).toContain('aria-label="Expand Announcement message"')
    expect(html).not.toContain('Wait for the plan handoff.')
  })

  it('folds a background task to one line with its status', () => {
    const html = renderMarkup(
      <SystemEventRow
        event={event({
          kind: 'background-task',
          title: 'Background task',
          message: 'Background command "Check" failed with exit code 1',
          task: { status: 'failed', command: 'pnpm check', outputFile: '/tmp/a.output' },
        })}
      />
    )

    expect(html).toContain('failed with exit code 1')
    expect(html).toContain('aria-label="Failed"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('pnpm check')
  })

  it('names You under a confirmation summary', () => {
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

    expect(html).toContain('>You<')
    expect(html).not.toContain(' · Confirmation')
    expect(html).toContain('Confirmed. Start Work')
    expect(html).toContain('border-primary')
    expect(html).not.toContain('User confirmed. Starting work.')
    expect(html).not.toContain('aria-label="Expand')
  })

  it('folds the category and detail of a collapsed question answer', () => {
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

    expect(html).toContain('>You<')
    expect(html).not.toContain(' · Questions')
    expect(html).toContain('Answered 2 questions.')
    expect(html).not.toContain('…')
    expect(html).toContain('border-primary')
    expect(html).toContain('aria-label="Expand You message"')
    expect(html).not.toContain('Q: Which runtime?')
  })

  it.each([
    ['system', {}],
    ['user', { actor: 'user' as const }],
    ['background task', { task: { status: 'completed' as const, taskID: 't1' } }],
  ])('can star a %s row', (_name, overrides) => {
    const html = renderMarkup(
      <SystemEventRow
        event={event(overrides as Partial<SystemEvent>)}
        star={{ starred: true, onToggle: () => {} }}
      />
    )

    expect(html).toContain('title="Unstar message"')
    expect(html).toContain('>Starred</span>')
  })
})
