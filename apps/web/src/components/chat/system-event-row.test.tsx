import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SystemEventRow } from '@/components/chat/system-event-row'
import type { SystemEvent } from '@/features/chat/system-events'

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
  it('renders the category as the sender with the message as a preview', () => {
    const html = renderToStaticMarkup(<SystemEventRow event={event()} />)

    expect(html).toContain('Navigation')
    expect(html).toContain('Location changed to /workspace/clara')
  })

  it('uses the message row chrome instead of dividers or a chip', () => {
    const html = renderToStaticMarkup(<SystemEventRow event={event()} />)

    expect(html).not.toContain('h-px')
    expect(html).not.toContain('max-w-[min(34rem,80%)]')
  })

  it('folds a multi-line reminder behind its first-line preview', () => {
    const html = renderToStaticMarkup(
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

  it('leaves a short one-line event visible without a fold control', () => {
    const html = renderToStaticMarkup(
      <SystemEventRow
        event={event({
          id: 'confirmation-1',
          kind: 'build-start',
          title: 'Confirmation',
          message: 'User confirmed. Starting work.',
        })}
      />
    )

    expect(html).toContain('User confirmed. Starting work.')
    expect(html).not.toContain('aria-label="Expand')
  })
})
