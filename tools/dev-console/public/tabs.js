// Accessible view tabs for the console. Panels are already in the document, so
// switching never discards form input, logs, or the persistent job dock.

export const TAB_ORDER = ['overview', 'services', 'storage', 'releases', 'actions']

export function resolveTab(value, tabs = TAB_ORDER) {
  const name = String(value ?? '').replace(/^#/, '')
  return tabs.includes(name) ? name : 'overview'
}

export function stepTab(current, key, tabs = TAB_ORDER) {
  if (tabs.length === 0) return null
  const index = Math.max(0, tabs.indexOf(current))
  if (key === 'ArrowRight') return tabs[(index + 1) % tabs.length]
  if (key === 'ArrowLeft') return tabs[(index - 1 + tabs.length) % tabs.length]
  if (key === 'Home') return tabs[0]
  if (key === 'End') return tabs[tabs.length - 1]
  return null
}

export function initTabs({ tablist, panels, page, onChange = () => {} }) {
  if (!tablist) return { activate() {}, current: () => 'overview' }

  const buttons = [...tablist.querySelectorAll('[role="tab"][data-tab]')]
  const byName = new Map(buttons.map((button) => [button.dataset.tab, button]))
  const panelList = [...panels]
  let active = null

  function activate(name, { focus = false, updateHash = false } = {}) {
    const next = byName.has(name) ? name : 'overview'
    if (!byName.has(next)) return
    const changed = active !== next
    active = next

    for (const button of buttons) {
      const selected = button.dataset.tab === next
      button.setAttribute('aria-selected', selected ? 'true' : 'false')
      button.tabIndex = selected ? 0 : -1
    }
    for (const panel of panelList) {
      panel.hidden = panel.dataset.tabPanel !== next
    }
    tablist.dataset.activeTab = next

    if (updateHash && window.location.hash !== `#${next}`) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}#${next}`
      )
    }
    if (focus) byName.get(next)?.focus({ preventScroll: true })
    if (changed) {
      page?.scrollTo?.({ top: 0 })
      onChange(next)
    }
  }

  tablist.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[role="tab"]') : null
    if (!target || !tablist.contains(target) || !target.dataset.tab) return
    activate(target.dataset.tab, { updateHash: true })
  })

  tablist.addEventListener('keydown', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[role="tab"]') : null
    if (!target || !tablist.contains(target) || !target.dataset.tab) return
    const next = stepTab(
      target.dataset.tab,
      event.key,
      buttons.map((button) => button.dataset.tab)
    )
    if (!next) return
    event.preventDefault()
    activate(next, { focus: true, updateHash: true })
  })

  window.addEventListener('hashchange', () => {
    const names = buttons.map((button) => button.dataset.tab)
    const name = String(window.location.hash).replace(/^#/, '')
    if (names.includes(name)) activate(name)
  })

  activate(
    resolveTab(
      window.location.hash,
      buttons.map((button) => button.dataset.tab)
    )
  )
  return { activate, current: () => active }
}
