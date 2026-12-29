import { useEffect, useLayoutEffect, useRef } from 'react'
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react'
import { Toaster as Sonner, toast, useSonner, type ToasterProps } from 'sonner'
import {
  CheckCircleIcon,
  InfoIcon,
  WarningIcon,
  XCircleIcon,
  SpinnerIcon,
} from '@phosphor-icons/react'
import './sonner.css'

const toastSelector = '[data-sonner-toast]'
const toasterSelector = '[data-sonner-toaster]'
const interactiveSelector = 'button, a, input, select, textarea, [data-button]'
const defaultToastDuration = 4000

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

const Toaster = ({
  theme = 'system',
  id,
  duration,
  toastOptions,
  style,
  ...props
}: ToasterProps) => {
  const surfaceRef = useRef<HTMLDivElement>(null)
  const { toasts } = useSonner()
  const defaultDuration = toastOptions?.duration ?? duration ?? defaultToastDuration

  /*
   * Sonner keeps the duration on the toast record, not the node. Mirror it
   * onto each node so the progress line follows per-toast lifetimes, including
   * an explicit duration and the lifetime of a promise once it settles.
   */
  useLayoutEffect(() => {
    const root = surfaceRef.current
    if (!root) return
    const active = toasts.filter(
      (item) => ('toasterId' in item ? item.toasterId : undefined) === id
    )
    const nodes = Array.from(root.querySelectorAll<HTMLElement>(toastSelector)).filter(
      (node) => node.dataset.removed !== 'true'
    )
    nodes.forEach((node, index) => {
      const item = active[index]
      if (!item) return
      const itemDuration =
        item.duration || toastOptions?.duration || duration || defaultToastDuration
      if (Number.isFinite(itemDuration)) {
        node.style.setProperty('--clara-toast-duration', `${itemDuration}ms`)
        node.removeAttribute('data-clara-progress')
      } else {
        node.style.removeProperty('--clara-toast-duration')
        node.setAttribute('data-clara-progress', 'none')
      }
    })
  }, [duration, id, toastOptions?.duration, toasts])

  /*
   * Sonner pauses its timers while the stack is held open, a pointer is down,
   * or the document is hidden. Pause the line on the same signals so it does
   * not arrive before the toast can dismiss.
   */
  useEffect(() => {
    const root = surfaceRef.current
    if (!root) return
    let interacting = false
    const sync = () => {
      root.toggleAttribute(
        'data-clara-progress-paused',
        interacting || document.visibilityState === 'hidden'
      )
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (
        !(target instanceof Element) ||
        !root.contains(target) ||
        !target.closest(toasterSelector)
      ) {
        return
      }
      interacting = true
      sync()
    }
    const handlePointerEnd = () => {
      if (!interacting) return
      interacting = false
      sync()
    }
    document.addEventListener('visibilitychange', sync)
    root.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('pointerup', handlePointerEnd)
    window.addEventListener('pointercancel', handlePointerEnd)
    sync()
    return () => {
      document.removeEventListener('visibilitychange', sync)
      root.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('pointerup', handlePointerEnd)
      window.removeEventListener('pointercancel', handlePointerEnd)
    }
  }, [])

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
    <div
      ref={surfaceRef}
      style={
        {
          '--clara-toast-duration': `${
            Number.isFinite(defaultDuration) ? defaultDuration : defaultToastDuration
          }ms`,
        } as CSSProperties
      }
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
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
            ...style,
          } as CSSProperties
        }
        toastOptions={{
          /*
           * The shared stylesheet owns the toast skin so every surface and the
           * dev UI kit render the same notification. Hosts only choose the
           * toaster's position and offset.
           */
          ...toastOptions,
          classNames: {
            ...toastOptions?.classNames,
            toast: ['cn-toast', toastOptions?.classNames?.toast].filter(Boolean).join(' '),
          },
        }}
        duration={duration}
        {...props}
      />
    </div>
  )
}

export { Toaster, toast }
