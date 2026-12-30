import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import {
  CloseWarningDialog,
  type CloseWarningDialogProps,
} from '@/components/desktop/close-warning-dialog'

vi.mock('@clara/ui/components/dialog', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Dialog: Box,
    DialogContent: ({
      children,
      showCloseButton,
      onPointerDownOutside,
      onInteractOutside,
    }: {
      children?: ReactNode
      showCloseButton?: boolean
      onPointerDownOutside?: (event: unknown) => void
      onInteractOutside?: (event: unknown) => void
    }) => {
      let blocked = false
      const preventDefault = () => {
        blocked = true
      }
      if (onPointerDownOutside) onPointerDownOutside({ preventDefault })
      if (onInteractOutside) onInteractOutside({ preventDefault })
      return (
        <div
          data-show-close-button={String(showCloseButton)}
          data-outside-blocked={String(blocked)}
        >
          {children}
        </div>
      )
    },
    DialogDescription: Box,
    DialogFooter: Box,
    DialogHeader: Box,
    DialogTitle: Box,
  }
})

vi.mock('@clara/ui/components/checkbox', () => ({
  Checkbox: ({
    id,
    checked = false,
    disabled = false,
  }: {
    id?: string
    checked?: boolean | 'indeterminate'
    disabled?: boolean
  }) => <input id={id} type="checkbox" checked={checked === true} disabled={disabled} readOnly />,
}))

const BASE: CloseWarningDialogProps = {
  activeCount: 1,
  remaining: null,
  dontAskAgain: false,
  ending: false,
  onDontAskAgainChange: vi.fn(),
  onEndAndClose: vi.fn(),
  onCloseKeepingRunning: vi.fn(),
  onTryAgain: vi.fn(),
  onCloseAnyway: vi.fn(),
  onCancel: vi.fn(),
}

function render(overrides: Partial<CloseWarningDialogProps> = {}) {
  return renderToStaticMarkup(<CloseWarningDialog {...BASE} {...overrides} />)
}

function buttonMarkup(html: string, label: string): string {
  const labelIndex = html.indexOf(label)
  expect(labelIndex).toBeGreaterThanOrEqual(0)
  const start = html.lastIndexOf('<button', labelIndex)
  const end = html.indexOf('>', start)
  return html.slice(start, end + 1)
}

function buttonIsDisabled(html: string, label: string): boolean {
  return /\sdisabled(?:="")?(?=[\s>])/.test(buttonMarkup(html, label))
}

describe('CloseWarningDialog copy', () => {
  it('uses singular copy and controls for one running thread', () => {
    const html = render()

    expect(html).toContain('End 1 running thread before closing?')
    expect(html).toContain(
      'This thread is still running on your adapters. It will keep running after Clara closes unless you end it first.'
    )
    expect(html).toContain('Don’t ask again')
    expect(html).toContain('Turns this warning off in Settings → Preferences.')
    expect(html).toContain('End thread and close')
    expect(html).toContain('Close, keep running')
    expect(html).toContain('>Cancel</button>')
    expect(html).not.toContain('role="alert"')
    expect(html).toContain('data-show-close-button="false"')
    expect(html).toContain('data-outside-blocked="true"')
    expect(buttonIsDisabled(html, 'End thread and close')).toBe(false)
  })

  it('uses plural copy for several running threads', () => {
    const html = render({ activeCount: 3 })

    expect(html).toContain('End 3 running threads before closing?')
    expect(html).toContain(
      'These threads are still running on your adapters. They will keep running after Clara closes unless you end them first.'
    )
    expect(html).toContain('End threads and close')
    expect(html).toContain('Close, keep running')
  })

  it('shows the checkbox state and disables the dialog while ending', () => {
    const idle = render({ dontAskAgain: true })
    expect(/<input[^>]*checked/.test(idle)).toBe(true)
    expect(buttonIsDisabled(idle, 'Cancel')).toBe(false)

    const ending = render({ ending: true })
    expect(ending).toContain('animate-spin')
    expect(ending).toContain('Ending threads…')
    expect(ending).not.toContain('End thread and close')
    expect(buttonIsDisabled(ending, 'Cancel')).toBe(true)
    expect(buttonIsDisabled(ending, 'Close, keep running')).toBe(true)
    expect(buttonIsDisabled(ending, 'Ending threads…')).toBe(true)
    expect(/<input[^>]*disabled/.test(ending)).toBe(true)
  })
})

describe('CloseWarningDialog failure state', () => {
  it('reports the remaining count with retry, close anyway, and cancel', () => {
    const html = render({ activeCount: 3, remaining: 2, dontAskAgain: true })

    expect(html).toContain('End 2 running threads before closing?')
    expect(html).toContain('role="alert"')
    expect(html).toContain('2 threads are still running.')
    expect(html).toContain('Try again')
    expect(html).toContain('Close anyway')
    expect(html).toContain('>Cancel</button>')
    expect(html).not.toContain('Close, keep running')
    expect(html).not.toContain('End threads and close')
    expect(/<input[^>]*checked/.test(html)).toBe(true)
  })

  it('uses singular failure copy for one remaining thread', () => {
    const html = render({ activeCount: 3, remaining: 1 })

    expect(html).toContain('End 1 running thread before closing?')
    expect(html).toContain('This thread is still running on your adapters.')
    expect(html).toContain('1 thread is still running.')
    expect(buttonIsDisabled(html, 'Try again')).toBe(false)
  })

  it('disables every failure action while retrying', () => {
    const html = render({ remaining: 2, ending: true })

    expect(html).toContain('Trying again…')
    expect(html).not.toContain('>Try again<')
    expect(buttonIsDisabled(html, 'Trying again…')).toBe(true)
    expect(buttonIsDisabled(html, 'Close anyway')).toBe(true)
    expect(buttonIsDisabled(html, 'Cancel')).toBe(true)
  })
})
