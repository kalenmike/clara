import {
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import {
  handleRegionNavigationKeyDown,
  registerNavigationRegionCommands,
  type NavigationRegionCommands,
} from '@/features/navigation/region-navigation'

const FOCUSABLE_SELECTOR =
  'a[href], button, input, textarea, select, summary, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])'

/**
 * Registers the region's single command set. Rows never register anything;
 * their DOM markers are resolved by the delegated handler when a key is used.
 */
export function useNavigationRegion<T extends HTMLElement>(commands?: NavigationRegionCommands) {
  const ref = useRef<T>(null)
  const commandsRef = useRef(commands)
  commandsRef.current = commands

  useEffect(() => {
    const region = ref.current
    if (!region) return
    return registerNavigationRegionCommands(region, {
      reveal: (item) => commandsRef.current?.reveal?.(item) ?? false,
      dismiss: () => commandsRef.current?.dismiss?.() ?? false,
    })
  }, [])

  return ref
}

/** React capture wrapper: native key events reach the core decision once. */
export function handleNavigationKeyDownCapture(event: ReactKeyboardEvent<HTMLElement>): void {
  if (!handleRegionNavigationKeyDown(event.nativeEvent)) return
  event.stopPropagation()
}

/**
 * Clicking a region's blank surface focuses the region itself without adding a
 * Tab stop. Focusable descendants keep their normal click handling.
 */
export function handleNavigationClickCapture(event: ReactMouseEvent<HTMLElement>): void {
  if (event.button !== 0) return
  const target = event.target
  if (!(target instanceof Element)) return
  if (target.closest(FOCUSABLE_SELECTOR)) return

  const region = target.closest<HTMLElement>('[data-navigation-region]')
  if (!region) return
  if (document.activeElement === region) return
  region.focus({ preventScroll: true })
}
