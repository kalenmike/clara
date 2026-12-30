import { isTextEntryTarget } from '@/lib/keyboard'
import { readVimNavigation } from '@/features/navigation/vim-navigation'

const NAVIGATION_REGION_ATTRIBUTE = 'data-navigation-region'
const NAVIGATION_NATIVE_ATTRIBUTE = 'data-navigation-native'
const NAVIGATION_DISCLOSURE_ATTRIBUTE = 'data-navigation-disclosure'
export const NAVIGATION_INFO_ATTRIBUTE = 'data-navigation-info'
const NAVIGATION_ITEM_ATTRIBUTE = 'data-navigation-item'
const NAVIGATION_FOCUS_ATTRIBUTE = 'data-navigation-focus'

const REGION_SELECTOR = `[${NAVIGATION_REGION_ATTRIBUTE}]`
const NATIVE_SELECTOR = `[${NAVIGATION_NATIVE_ATTRIBUTE}]`
const DISCLOSURE_SELECTOR = `[${NAVIGATION_DISCLOSURE_ATTRIBUTE}]`
const INFO_SELECTOR = `[${NAVIGATION_INFO_ATTRIBUTE}]`
const ITEM_SELECTOR = `[${NAVIGATION_ITEM_ATTRIBUTE}]`
const FOCUS_ATTRIBUTE_SELECTOR = `[${NAVIGATION_FOCUS_ATTRIBUTE}]`
const FOCUSABLE_SELECTOR = 'a[href], button, input, select, textarea, [tabindex]'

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

function isAvailableFocusTarget(target: HTMLElement): boolean {
  if (!target.isConnected) return false
  if (target.closest('[hidden], [inert], [aria-hidden="true"]')) return false
  if (target.matches(':disabled, [aria-disabled="true"]')) return false
  return target.getClientRects().length > 0
}

/** Resolve a semantic row to the one control that receives keyboard focus. */
function primaryFocusTarget(item: HTMLElement): HTMLElement | null {
  const explicit = item.hasAttribute(NAVIGATION_FOCUS_ATTRIBUTE)
    ? item
    : item.querySelector<HTMLElement>(FOCUS_ATTRIBUTE_SELECTOR)
  const target = explicit ?? (item.matches(FOCUSABLE_SELECTOR) ? item : null)
  if (!target || target.closest(NATIVE_SELECTOR)) return null
  return isAvailableFocusTarget(target) ? target : null
}

function focusItem(item: HTMLElement): boolean {
  const target = primaryFocusTarget(item)
  if (!target) return false
  target.focus()
  return document.activeElement === target
}

/**
 * Walk lazily from the focused semantic item until the next reachable item is
 * found. Nothing is cached between key presses, so filtered, collapsed, and
 * newly rendered rows are always honored without observers.
 */
function moveVerticalFocus(
  region: HTMLElement,
  focused: HTMLElement,
  direction: 'up' | 'down'
): void {
  const walker = document.createTreeWalker(region, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      return node instanceof HTMLElement && node.hasAttribute(NAVIGATION_ITEM_ATTRIBUTE)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP
    },
  })
  const current = focused.closest<HTMLElement>(ITEM_SELECTOR)
  const currentItem = current && region.contains(current) ? current : null

  if (direction === 'down') {
    walker.currentNode = currentItem ?? region
    while (walker.nextNode()) {
      if (walker.currentNode instanceof HTMLElement && focusItem(walker.currentNode)) return
    }
    return
  }

  if (currentItem) {
    walker.currentNode = currentItem
    while (walker.previousNode()) {
      if (walker.currentNode instanceof HTMLElement && focusItem(walker.currentNode)) return
    }
    return
  }

  // With no current row, Up starts at the region's last reachable item.
  let last: HTMLElement | null = null
  while (walker.nextNode()) {
    if (!(walker.currentNode instanceof HTMLElement)) continue
    if (primaryFocusTarget(walker.currentNode)) last = walker.currentNode
  }
  if (last) focusItem(last)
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
    moveVerticalFocus(region, focused, intent)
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
