/** Scrolls a setting into view and outlines it briefly. False if not rendered. */
export function revealSetting(anchor: string): boolean {
  const element = document.getElementById(anchor)
  if (!element) return false
  // A tall card starts at its header; centering it would hide the title.
  const tall = element.offsetHeight > window.innerHeight / 2
  element.style.scrollMarginTop = '1.5rem'
  element.scrollIntoView({ block: tall ? 'start' : 'center' })
  // Rows and cards need this to take focus; a button must stay in the tab order.
  if (element.tabIndex < 0) {
    element.tabIndex = -1
    element.style.outline = 'none'
  }
  element.focus({ preventScroll: true })
  const radius = getComputedStyle(element).getPropertyValue('--r-popover').trim() || '0px'
  element.animate(
    [
      { boxShadow: '0 0 0 2px var(--ring)', borderRadius: radius },
      { boxShadow: '0 0 0 2px var(--ring)', borderRadius: radius, offset: 0.6 },
      { boxShadow: '0 0 0 2px transparent', borderRadius: radius },
    ],
    { duration: 1_800 }
  )
  return true
}
