import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import {
  CloseWarningDialog,
  type CloseWarningDialogProps,
} from '@/components/desktop/close-warning-dialog'

vi.mock('@clara/ui/components/dialog', () => {
  const Box = ({ children, className }: { children?: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  )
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
  automatic: false,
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

    expect(html).toContain('Close Clara with 1 running thread?')
    expect(html).toContain(
      'This thread is still running on your adapters. Choose whether to end it or leave it running when Clara closes.'
    )
    expect(html).toContain('Don’t ask again')
    expect(html).toContain('Remembers the option you choose. Change it in Settings → Preferences.')
    expect(html).toContain('End thread')
    expect(html).toContain('Leave running')
    expect(html).not.toContain('>Cancel</button>')
    expect(html).not.toContain('End thread and close')
    expect(html).not.toContain('Close, keep running')
    expect(html).not.toContain('role="alert"')
    expect(html).toContain('data-show-close-button="true"')
    expect(html).toContain('data-outside-blocked="true"')
    expect(html).toContain('flex-row flex-wrap justify-end')
    expect(buttonIsDisabled(html, 'End thread')).toBe(false)
  })

  it('uses plural copy for several running threads', () => {
    const html = render({ activeCount: 3 })

    expect(html).toContain('Close Clara with 3 running threads?')
    expect(html).toContain(
      'These threads are still running on your adapters. Choose whether to end them or leave them running when Clara closes.'
    )
    expect(html).toContain('End all threads')
    expect(html).toContain('Leave running')
    expect(html).not.toContain('>Cancel</button>')
  })

  it('shows the checkbox state and disables the dialog while ending', () => {
    const idle = render({ dontAskAgain: true })
    expect(/<input[^>]*checked/.test(idle)).toBe(true)
    expect(buttonIsDisabled(idle, 'Leave running')).toBe(false)

    const ending = render({ ending: true })
    expect(ending).toContain('animate-spin')
    expect(ending).toContain('Ending thread…')
    expect(ending).not.toContain('End thread')
    expect(buttonIsDisabled(ending, 'Leave running')).toBe(true)
    expect(buttonIsDisabled(ending, 'Ending thread…')).toBe(true)
    expect(/<input[^>]*disabled/.test(ending)).toBe(true)
  })
})

describe('CloseWarningDialog automatic end', () => {
  it('shows progress without offering a choice to remember', () => {
    const html = render({ activeCount: 2, automatic: true, ending: true })

    expect(html).toContain('Clara will close once these threads stop.')
    expect(html).not.toContain('Choose whether to end')
    expect(html).toContain('Ending threads…')
    expect(html).not.toContain('Don’t ask again')
  })

  it('offers the usual actions after a failure', () => {
    const html = render({ activeCount: 2, automatic: true, remaining: 2 })

    expect(html).toContain('Choose whether to end them')
    expect(html).toContain('Try again')
    expect(html).toContain('Leave running')
    expect(html).not.toContain('Don’t ask again')
  })
})

describe('CloseWarningDialog failure state', () => {
  it('reports the remaining count with retry and leave running', () => {
    const html = render({ activeCount: 3, remaining: 2, dontAskAgain: true })

    expect(html).toContain('Close Clara with 2 running threads?')
    expect(html).toContain('role="alert"')
    expect(html).toContain('2 threads are still running.')
    expect(html).toContain('Try again')
    expect(html).toContain('Leave running')
    expect(html).not.toContain('>Cancel</button>')
    expect(html).not.toContain('Close anyway')
    expect(html).not.toContain('Close, keep running')
    expect(html).not.toContain('End all threads')
    expect(/<input[^>]*checked/.test(html)).toBe(true)
  })

  it('uses singular failure copy for one remaining thread', () => {
    const html = render({ activeCount: 3, remaining: 1 })

    expect(html).toContain('Close Clara with 1 running thread?')
    expect(html).toContain('This thread is still running on your adapters.')
    expect(html).toContain('1 thread is still running.')
    expect(buttonIsDisabled(html, 'Try again')).toBe(false)
  })

  it('disables every failure action while retrying', () => {
    const html = render({ remaining: 2, ending: true })

    expect(html).toContain('Trying again…')
    expect(html).not.toContain('>Try again<')
    expect(buttonIsDisabled(html, 'Trying again…')).toBe(true)
    expect(buttonIsDisabled(html, 'Leave running')).toBe(true)
    expect(html).not.toContain('>Cancel</button>')
  })
})
