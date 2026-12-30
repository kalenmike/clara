import { isTextEntryTarget } from '@/lib/keyboard'
import { readVimNavigation } from '@/features/navigation/vim-navigation'

const NAVIGATION_REGION_ATTRIBUTE = 'data-navigation-region'
const NAVIGATION_NATIVE_ATTRIBUTE = 'data-navigation-native'
const NAVIGATION_DISCLOSURE_ATTRIBUTE = 'data-navigation-disclosure'
export const NAVIGATION_INFO_ATTRIBUTE = 'data-navigation-info'
const NAVIGATION_SCROLL_ATTRIBUTE = 'data-navigation-scroll'

const REGION_SELECTOR = `[${NAVIGATION_REGION_ATTRIBUTE}]`
const NATIVE_SELECTOR = `[${NAVIGATION_NATIVE_ATTRIBUTE}]`
const DISCLOSURE_SELECTOR = `[${NAVIGATION_DISCLOSURE_ATTRIBUTE}]`
const INFO_SELECTOR = `[${NAVIGATION_INFO_ATTRIBUTE}]`

/** One keyboard scroll step, kept independent of text size and row height. */
export const NAVIGATION_SCROLL_STEP = 48

type RegionCommandSet = {
  reveal?: (item: HTMLElement) => boolean
  dismiss?: () => boolean
}

export type NavigationRegionCommands = RegionCommandSet

const commandsByRegion = new WeakMap<HTMLElement, RegionCommandSet>()

/** Commands belong to the region, never to individual rows. */
export function registerNavigationRegionCommands(
  region: HTMLElement,
  commands: RegionCommandSet
): () => void {
  commandsByRegion.set(region, commands)
  return () => {
    if (commandsByRegion.get(region) === commands) commandsByRegion.delete(region)
  }
}

export type NavigationIntent = 'up' | 'down' | 'left' | 'right'

const ARROW_INTENTS: Record<string, NavigationIntent> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

const VIM_INTENTS: Record<string, NavigationIntent> = {
  k: 'up',
  j: 'down',
  h: 'left',
  l: 'right',
}

/** The physical navigation key, independent of focus and region discovery. */
export function navigationKeyIntent(key: string, vimEnabled: boolean): NavigationIntent | null {
  const arrow = ARROW_INTENTS[key]
  if (arrow) return arrow
  if (!vimEnabled) return null
  return VIM_INTENTS[key.toLowerCase()] ?? null
}

export type DisclosurePlan =
  { action: 'expand' | 'collapse'; consume: true } | { action: 'none'; consume: true }

/**
 * Left only closes and Right only expands. An already-open disclosure ignores
 * Right rather than cycling, so holding a key never surprises the user.
 */
export function planDisclosureNavigation(
  intent: 'left' | 'right',
  expanded: boolean
): DisclosurePlan {
  if (intent === 'left') {
    return expanded ? { action: 'collapse', consume: true } : { action: 'none', consume: true }
  }
  return expanded ? { action: 'none', consume: true } : { action: 'expand', consume: true }
}

function intentFor(event: KeyboardEvent): NavigationIntent | null {
  if (event.isComposing || event.keyCode === 229) return null
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null
  return navigationKeyIntent(event.key, readVimNavigation())
}

function ownsNativeKeys(element: HTMLElement): boolean {
  if (isTextEntryTarget(element)) return true
  if (
    element.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'
    )
  ) {
    return true
  }
  return element.closest(NATIVE_SELECTOR) !== null
}

function isDisclosure(trigger: HTMLElement): boolean {
  const disabled =
    (trigger instanceof HTMLButtonElement && trigger.disabled) ||
    trigger.getAttribute('aria-disabled') === 'true'
  return !disabled && trigger.hasAttribute('aria-expanded')
}

function isExpanded(trigger: HTMLElement): boolean {
  return trigger.getAttribute('aria-expanded') === 'true'
}

function activate(trigger: HTMLElement): void {
  trigger.click()
}

function isVerticallyScrollable(element: HTMLElement): boolean {
  if (element.scrollHeight <= element.clientHeight + 1) return false
  // A marked region scroller is authoritative even if a WebView reports an
  // unexpected computed overflow value for it.
  if (element.hasAttribute(NAVIGATION_SCROLL_ATTRIBUTE)) return true
  const overflow = window.getComputedStyle(element).overflowY
  return overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay'
}

/** The nearest vertical scroller between focus and the region itself. */
function findVerticalScrollOwner(focused: HTMLElement, region: HTMLElement): HTMLElement {
  let current: HTMLElement | null = focused
  while (current) {
    if (isVerticallyScrollable(current)) return current
    if (current === region) break
    current = current.parentElement
  }

  const primary = region.querySelector<HTMLElement>(`[${NAVIGATION_SCROLL_ATTRIBUTE}]`)
  if (primary && isVerticallyScrollable(primary)) return primary
  return region
}

/**
 * Move by one fixed step with a direct scrollTop assignment. WebKit-based
 * desktop WebViews can silently ignore the ScrollToOptions form of scrollBy.
 */
export function applyVerticalScroll(owner: { scrollTop: number }, direction: 'up' | 'down'): void {
  const delta = direction === 'down' ? NAVIGATION_SCROLL_STEP : -NAVIGATION_SCROLL_STEP
  owner.scrollTop = Math.max(0, owner.scrollTop + delta)
}

/**
 * The single delegated navigation decision. It returns true only when the key
 * belongs to the focused region, so unrelated controls keep their browser and
 * library behavior.
 */
export function handleRegionNavigationKeyDown(event: KeyboardEvent): boolean {
  if (event.defaultPrevented) return false

  const focused = document.activeElement
  if (!(focused instanceof HTMLElement)) return false
  const region = focused.closest<HTMLElement>(REGION_SELECTOR)
  if (!region) return false
  if (ownsNativeKeys(focused)) return false

  const commands = commandsByRegion.get(region)

  if (event.key === 'Escape') {
    if (!commands?.dismiss?.()) return false
    event.preventDefault()
    return true
  }

  const intent = intentFor(event)
  if (!intent) return false

  if (intent === 'up' || intent === 'down') {
    applyVerticalScroll(findVerticalScrollOwner(focused, region), intent)
    event.preventDefault()
    return true
  }

  if (intent === 'left') {
    if (commands?.dismiss?.()) {
      event.preventDefault()
      return true
    }
    return runDisclosurePlan(focused, intent, event)
  }

  const info = focused.closest<HTMLElement>(INFO_SELECTOR)
  if (info && commands?.reveal?.(info)) {
    event.preventDefault()
    return true
  }

  return runDisclosurePlan(focused, intent, event)
}

function runDisclosurePlan(
  focused: HTMLElement,
  intent: 'left' | 'right',
  event: KeyboardEvent
): boolean {
  const disclosure = focused.closest<HTMLElement>(DISCLOSURE_SELECTOR)
  if (!disclosure) return false
  const plan = planDisclosureNavigation(intent, isExpanded(disclosure))
  if (plan.action !== 'none' && isDisclosure(disclosure)) activate(disclosure)
  if (plan.consume) event.preventDefault()
  return plan.consume
}
