import type { KeyboardEvent, MouseEvent } from 'react'
import { Toaster as Sonner, toast, type ToasterProps } from 'sonner'
import {
  CheckCircleIcon,
  InfoIcon,
  WarningIcon,
  XCircleIcon,
  SpinnerIcon,
} from '@phosphor-icons/react'

const toastSelector = '[data-sonner-toast]'
const toasterSelector = '[data-sonner-toaster]'
const interactiveSelector = 'button, a, input, select, textarea, [data-button]'

/*
 * Sonner mounts toasts newest first, while `toast.getToasts()` lists them
 * oldest first, so a node resolves to its toast by counting back from the end.
 * Exiting toasts are skipped: they keep a node while the leave animation runs
 * but are already gone from `getToasts()`. Only toasts addressed to this
 * toaster (by `toasterId`, or none for the unnamed toaster) are counted, so a
 * page can mount a second, named toaster without breaking the mapping.
 */
const findToast = (target: Element, toasterId: string | undefined) => {
  const element = target.closest<HTMLElement>(toastSelector)
  const list = element?.closest(toasterSelector)
  if (!element || !list || element.dataset.dismissible === 'false') return undefined
  const onScreen = Array.from(list.querySelectorAll<HTMLElement>(toastSelector)).filter(
    (node) => node.dataset.removed !== 'true'
  )
  const active = toast
    .getToasts()
    .filter((item) => ('toasterId' in item ? item.toasterId : undefined) === toasterId)
  return active[active.length - 1 - onScreen.indexOf(element)]
}

const Toaster = ({ theme = 'system', id, ...props }: ToasterProps) => {
  /*
   * Toasts carry no close control: clicking or tapping the notification itself
   * dismisses it, and so does Enter or Space on a focused toast, so the surface
   * stays quiet without losing the keyboard path the button used to provide.
   */
  const dismissToast = (target: Element) => {
    const clicked = findToast(target, id)
    if (clicked) toast.dismiss(clicked.id)
  }

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element
    if (target.closest(interactiveSelector)) return
    dismissToast(target)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as Element
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (target.closest(interactiveSelector)) return
    event.preventDefault()
    dismissToast(target)
  }

  return (
    <div onClick={handleClick} onKeyDown={handleKeyDown}>
      <Sonner
        id={id}
        theme={theme as ToasterProps['theme']}
        className="toaster group"
        icons={{
          success: <CheckCircleIcon className="size-4" />,
          info: <InfoIcon className="size-4" />,
          warning: <WarningIcon className="size-4" />,
          error: <XCircleIcon className="size-4" />,
          loading: <SpinnerIcon className="size-4 animate-spin" />,
        }}
        style={
          {
            '--normal-bg': 'var(--popover)',
            '--normal-text': 'var(--popover-foreground)',
            '--normal-border': 'var(--border)',
            '--border-radius': 'var(--r-popover)',
            fontFamily: 'var(--font-sans)',
          } as React.CSSProperties
        }
        toastOptions={{
          /*
           * The toast wears the shared skin here, not in a host stylesheet, so
           * every surface and the dev UI kit render the same notification. Hosts
           * only choose the toaster's position and offset.
           */
          classNames: {
            toast: [
              'cn-toast cursor-pointer',
              '[--clara-toast-accent:var(--primary)]',
              'data-[type=error]:[--clara-toast-accent:var(--destructive)]',
              'data-[styled=true]:[box-shadow:inset_2px_0_0_var(--clara-toast-accent),0_4px_12px_rgba(0,0,0,0.1)]!',
            ].join(' '),
            icon: 'text-[var(--clara-toast-accent)]',
            description: 'text-muted-foreground!',
          },
        }}
        {...props}
      />
    </div>
  )
}

export { Toaster, toast }
