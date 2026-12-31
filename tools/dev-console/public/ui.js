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
    blurb: 'Runs in this checkout and changes only local state.',
  },
  install: {
    title: 'Installs',
    blurb: 'Changes installed tools on this machine.',
  },
  production: {
    title: 'Production',
    blurb: 'Publishes or deploys changes outside this checkout.',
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

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const clockFormatter = new Intl.DateTimeFormat(undefined, {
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

export function groupStorageLocations(locations) {
  const groups = { clara: [], repository: [], worktrees: [], other: [] }
  for (const location of list(locations).filter(isRecord)) {
    const kind = str(location.kind)
    if (kind === 'config' || kind === 'data') groups.clara.push(location)
    else if (kind === 'repository') groups.repository.push(location)
    else if (kind === 'worktree') groups.worktrees.push(location)
    else groups.other.push(location)
  }
  return groups
}

export function formatBytes(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let amount = value
  let index = 0
  while (amount >= 1024 && index < units.length - 1) {
    amount /= 1024
    index += 1
  }
  if (index === 0) return `${Math.round(amount)} B`
  const digits = amount >= 100 ? 0 : amount >= 10 ? 1 : 2
  let text = amount.toFixed(digits)
  if (text.includes('.')) text = text.replace(/\.?0+$/, '')
  return `${text} ${units[index]}`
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

function safeHttpUrl(value) {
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

function appendChildren(node, children) {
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

export function stateText(text, tone = 'neutral', attrs = {}) {
  return h(
    'span',
    { class: 'state-text', dataset: { tone }, ...attrs },
    h('span', {
      class: 'status-dot',
      dataset: { tone },
      'aria-hidden': 'true',
    }),
    h('span', { class: 'state-text-label' }, text)
  )
}

export function setStateText(element, text, tone = 'neutral') {
  if (!element) return
  element.dataset.tone = tone
  const label = element.querySelector('.state-text-label')
  if (label) label.textContent = text
  else element.textContent = text
  const dot = element.querySelector('.status-dot')
  if (dot) dot.dataset.tone = tone
}

function skeletonBar(modifier = 'is-medium', extra = '') {
  return h('span', { class: `skeleton-bar ${modifier}${extra ? ` ${extra}` : ''}` })
}

function skeletonFacts(count = 5) {
  const facts = h('div', { class: 'skeleton-facts' })
  for (let index = 0; index < count; index += 1) {
    facts.append(
      h(
        'div',
        { class: 'skeleton-fact' },
        skeletonBar(index % 2 === 0 ? 'is-short' : 'is-tiny'),
        skeletonBar(index % 2 === 0 ? 'is-long' : 'is-medium')
      )
    )
  }
  return facts
}

function skeletonTable(rows, columns) {
  const head = h('div', { class: 'skeleton-table-head' })
  for (let column = 0; column < columns; column += 1) {
    head.append(skeletonBar(column === 0 ? 'is-short' : 'is-tiny'))
  }
  const body = []
  for (let row = 0; row < rows; row += 1) {
    const line = h('div', { class: 'skeleton-table-row' })
    for (let column = 0; column < columns; column += 1) {
      line.append(skeletonBar(column === 0 ? 'is-short' : 'is-medium'))
    }
    body.push(line)
  }
  return h('div', { class: `skeleton-table skeleton-cols-${columns}` }, head, ...body)
}

function skeletonSubsection(rows, columns) {
  return h(
    'div',
    { class: 'skeleton-subsection' },
    skeletonBar('is-short', 'skeleton-heading'),
    skeletonTable(rows, columns)
  )
}

function skeletonFactsGrid(count) {
  const grid = h('div', { class: 'skeleton-facts-grid' })
  for (let index = 0; index < count; index += 1) {
    grid.append(
      h('div', { class: 'skeleton-fact-tile' }, skeletonBar('is-tiny'), skeletonBar('is-medium'))
    )
  }
  return grid
}

function skeletonActionCard() {
  return h(
    'div',
    { class: 'skeleton-action-card' },
    skeletonBar('is-short', 'skeleton-action-title'),
    skeletonBar('is-long'),
    skeletonBar('is-medium'),
    h(
      'div',
      { class: 'skeleton-fields' },
      h('span', { class: 'skeleton-field' }),
      h('span', { class: 'skeleton-field' })
    ),
    h('span', { class: 'skeleton-button' })
  )
}

function skeletonBand(effectKey) {
  return h(
    'div',
    { class: `skeleton-band skeleton-band-${effectKey}` },
    skeletonBar('is-short', 'skeleton-heading'),
    skeletonBar('is-medium', 'skeleton-band-desc'),
    skeletonBar('is-tiny', 'skeleton-group-title'),
    h('div', { class: 'skeleton-action-grid' }, skeletonActionCard(), skeletonActionCard())
  )
}

export function skeleton(kind, label = 'Loading…', options = {}) {
  const root = h('div', {
    class: `skeleton skeleton-${kind}`,
    role: 'status',
    'aria-busy': 'true',
  })
  if (label) root.append(h('span', { class: 'sr-only' }, label))
  const visual = h('div', { class: 'skeleton-visual', 'aria-hidden': 'true' })
  if (kind === 'overview') {
    for (let column = 0; column < 2; column += 1) {
      visual.append(
        h(
          'div',
          { class: 'skeleton-col' },
          skeletonBar('is-short', 'skeleton-heading'),
          skeletonFacts(5)
        )
      )
    }
  } else if (kind === 'versions') {
    visual.append(skeletonSubsection(3, 3), skeletonSubsection(2, 3))
  } else if (kind === 'services') {
    visual.append(
      skeletonSubsection(3, 6),
      h(
        'div',
        { class: 'skeleton-registry' },
        skeletonBar('is-short', 'skeleton-heading'),
        skeletonBar('is-long', 'skeleton-note'),
        skeletonFactsGrid(4)
      )
    )
  } else if (kind === 'releases') {
    visual.append(
      h(
        'div',
        { class: 'skeleton-status-line' },
        skeletonBar('is-short'),
        skeletonBar('is-medium')
      ),
      h(
        'div',
        { class: 'skeleton-summary' },
        ...Array.from({ length: 5 }, () =>
          h(
            'div',
            { class: 'skeleton-summary-item' },
            skeletonBar('is-short', 'skeleton-summary-label'),
            skeletonBar('is-tiny', 'skeleton-summary-value')
          )
        )
      ),
      h(
        'div',
        { class: 'skeleton-release-block' },
        skeletonBar('is-short', 'skeleton-heading'),
        skeletonTable(2, 4)
      ),
      h(
        'div',
        { class: 'skeleton-release-block' },
        skeletonBar('is-short', 'skeleton-heading'),
        skeletonFactsGrid(3)
      )
    )
  } else if (kind === 'storage') {
    visual.append(skeletonSubsection(4, 4))
  } else if (kind === 'actions') {
    const bands = list(options.bands).length ? options.bands : ['local', 'install']
    for (const effectKey of bands) visual.append(skeletonBand(effectKey))
  } else if (kind === 'modal') {
    visual.append(
      h('div', { class: 'skeleton-preview-meta' }, skeletonBar('is-tiny'), skeletonBar('is-long')),
      h(
        'div',
        { class: 'skeleton-preview-block' },
        skeletonBar('is-tiny'),
        h('span', { class: 'skeleton-code-block' })
      )
    )
  }
  root.append(visual)
  return root
}

const URL_PATTERN = /https?:\/\/[^\s<>"']+/g

export function splitUrlText(text) {
  const value = str(text)
  const segments = []
  URL_PATTERN.lastIndex = 0
  let last = 0
  let match
  while ((match = URL_PATTERN.exec(value))) {
    if (match.index > last) segments.push({ type: 'text', value: value.slice(last, match.index) })
    segments.push({ type: 'url', value: match[0] })
    last = match.index + match[0].length
  }
  if (last === 0) return [{ type: 'text', value }]
  if (last < value.length) segments.push({ type: 'text', value: value.slice(last) })
  return segments
}

export function urlTextNode(text) {
  const segments = splitUrlText(text)
  if (segments.length === 1 && segments[0].type === 'text') {
    return document.createTextNode(segments[0].value)
  }
  const fragment = document.createDocumentFragment()
  for (const segment of segments) {
    fragment.append(
      segment.type === 'url'
        ? h('span', { class: 'url-text' }, segment.value)
        : document.createTextNode(segment.value)
    )
  }
  return fragment
}

export function setTextWithUrls(node, text) {
  node.replaceChildren(urlTextNode(text))
}

export function linkNode(rawUrl, fallback = '—') {
  if (!hasText(rawUrl)) return h('span', { class: 'muted' }, fallback)
  const href = safeHttpUrl(rawUrl)
  if (!href) return h('span', { class: 'mono url-text' }, rawUrl)
  return h(
    'a',
    {
      href,
      class: 'link url-text',
      target: '_blank',
      rel: 'noopener noreferrer',
      title: 'Open in new tab',
    },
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
