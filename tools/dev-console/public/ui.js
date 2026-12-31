// Shared DOM, formatting, and semantic display helpers for Clara Dev.

export const coreVersionIds = ['cli', 'desktop', 'tui']
export const dirtyFileLimit = 6
export const runningStates = new Set([
  'running',
  'started',
  'active',
  'ready',
  'healthy',
  'up',
  'online',
])
export const stoppedStates = new Set([
  'stopped',
  'inactive',
  'exited',
  'disabled',
  'failed',
  'error',
  'crashed',
  'dead',
  'offline',
  'not-running',
  'not-installed',
])
export const startingStates = new Set(['starting', 'activating'])
export const stoppingStates = new Set(['stopping', 'deactivating'])
export const effectOrder = ['local', 'install', 'production']
export const effectInfo = {
  local: {
    title: 'Local actions',
    label: 'Local',
    blurb: 'Runs in this checkout and changes only local state.',
  },
  install: {
    title: 'Installs',
    label: 'Changes installed tools',
    blurb:
      'Changes installed tools on this machine. Each action previews its command before anything runs.',
  },
  production: {
    title: 'Production',
    label: 'Publishes / deploys',
    blurb:
      'Publishes / deploys changes outside this checkout. Each action previews the command and requires explicit confirmation.',
  },
}
export const serviceActionIds = {
  start: 'clara.service.start',
  stop: 'clara.service.stop',
  restart: 'clara.service.restart',
}
export const registryButtonDefs = [
  { key: 'start', id: 'registry.start', label: 'Start' },
  { key: 'startBuild', id: 'registry.startBuild', label: 'Rebuild & serve' },
  { key: 'rebuild', id: 'registry.rebuild', label: 'Rebuild store' },
  { key: 'stop', id: 'registry.stop', label: 'Stop' },
]
export const registryKeyByAction = {
  'registry.start': 'start',
  'registry.startBuild': 'startBuild',
  'registry.rebuild': 'rebuild',
  'registry.stop': 'stop',
}

export const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
export const clockFormatter = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function str(value) {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  return String(value)
}

export function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

export function list(value) {
  return Array.isArray(value) ? value : []
}

export function formatValue(value) {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

export function safeId(value) {
  return str(value).replace(/[^a-zA-Z0-9_-]/g, '-') || 'item'
}

export function humanize(value) {
  const text = str(value).trim()
  if (!text) return 'Unknown'
  const spaced = text.replace(/[_-]+/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

export function shortCommit(value) {
  const commit = str(value).trim()
  return commit ? commit.slice(0, 7) : ''
}

export function formatDateTime(value) {
  if (!hasText(value)) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? str(value) : dateTimeFormatter.format(date)
}

export function formatClock(value) {
  if (!hasText(value)) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? str(value) : clockFormatter.format(date)
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return ''
  if (ms < 1000) return `${Math.round(ms)}ms`
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`
  const whole = Math.floor(seconds)
  const minutes = Math.floor(whole / 60)
  const rest = whole % 60
  if (minutes < 60) return `${minutes}m ${String(rest).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

export function safeHttpUrl(value) {
  if (!hasText(value)) return null
  try {
    const url = new URL(value, window.location.href)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export function h(tag, attrs = null, ...children) {
  const node = document.createElement(tag)
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue
      if (key === 'class') node.className = value
      else if (key === 'text') node.textContent = value
      else if (key === 'dataset') Object.assign(node.dataset, value)
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value)
      } else if (
        key === 'checked' ||
        key === 'disabled' ||
        key === 'selected' ||
        key === 'required' ||
        key === 'hidden' ||
        key === 'open'
      ) {
        node[key] = Boolean(value)
      } else {
        node.setAttribute(key, value === true ? '' : String(value))
      }
    }
  }
  appendChildren(node, children)
  return node
}

export function appendChildren(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
}

export function replace(node, ...children) {
  const active = document.activeElement
  let restore = null
  if (active && node.contains(active)) {
    if (active.id) restore = `#${CSS.escape(active.id)}`
    else if (active.dataset && active.dataset.focusKey) {
      restore = `[data-focus-key="${CSS.escape(active.dataset.focusKey)}"]`
    }
  }
  node.replaceChildren()
  appendChildren(node, children)
  if (restore) {
    const next = node.querySelector(restore)
    if (next && !next.disabled && !next.hidden) next.focus({ preventScroll: true })
  }
}

export function noticeBox(tone, title, ...body) {
  return h(
    'div',
    { class: `notice notice-${tone}`, role: tone === 'danger' ? 'alert' : 'note' },
    h('strong', { class: 'notice-title' }, title),
    h('div', { class: 'notice-body' }, ...body)
  )
}

export function statusBadge(text, tone = 'neutral', attrs = {}) {
  return h('span', { class: 'status', dataset: { tone }, ...attrs }, text)
}

export function setStatusBadge(element, text, tone = 'neutral') {
  element.textContent = text
  element.dataset.tone = tone
}

export function linkNode(rawUrl, fallback = '—') {
  if (!hasText(rawUrl)) return h('span', { class: 'muted' }, fallback)
  const href = safeHttpUrl(rawUrl)
  if (!href) return h('span', { class: 'mono' }, rawUrl)
  return h(
    'a',
    { href, class: 'link', target: '_blank', rel: 'noopener noreferrer', title: 'Open in new tab' },
    rawUrl
  )
}

export function describeJobStatus(status) {
  const key = str(status).toLowerCase()
  if (key === 'running') return 'info'
  if (key === 'succeeded') return 'success'
  if (key === 'failed') return 'danger'
  if (key === 'cancelled') return 'warning'
  return 'neutral'
}

export function serviceTone(state) {
  const key = str(state).toLowerCase()
  if (runningStates.has(key)) return 'success'
  if (startingStates.has(key) || stoppingStates.has(key)) return 'info'
  if (key.includes('fail') || key.includes('error') || key.includes('crash')) return 'danger'
  return 'neutral'
}

export function artifactTone(state) {
  const key = str(state).toLowerCase()
  if (/(error|fail|invalid|missing)/.test(key)) return 'danger'
  if (/(required|pending|behind|dirty|stale|outdated|unknown|deploy|warn)/.test(key))
    return 'warning'
  if (/(up.?to.?date|released|current|ok|ready|clean|pass)/.test(key)) return 'success'
  return 'neutral'
}

export function releaseRegistryTone(state) {
  const key = str(state).toLowerCase()
  if (/(error|fail|invalid)/.test(key)) return 'danger'
  if (/(deploy|required|unknown|warn|stale|missing)/.test(key)) return 'warning'
  if (/(up.?to.?date|ok|ready|current|pass)/.test(key)) return 'success'
  return 'neutral'
}

export function normalizeEffect(value) {
  return value === 'install' || value === 'production' ? value : 'local'
}
