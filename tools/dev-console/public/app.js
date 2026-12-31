// Entry point for Clara Dev: state sync, live events, polling fallback, and the activity dock.

import { ApiError, apiRequest } from './api.js'
import {
  describeJobStatus,
  formatDateTime,
  formatDuration,
  formatValue,
  h,
  hasText,
  humanize,
  isRecord,
  list,
  replace,
  setStateText,
  setTextWithUrls,
  str,
} from './ui.js'
import { createRenderer } from './render.js'
import { createActions } from './actions.js'
import { initTabs } from './tabs.js'

const app = {
  token: '',
  refreshMs: 4000,
  bootstrap: null,
  state: null,
  stateUnavailable: '',
  catalog: null,
  catalogLoading: true,
  catalogError: null,
  booting: false,
  stateLoading: false,
  releasePending: false,
  storagePending: false,
  activeJob: null,
  activeJobID: null,
  selectedJob: null,
  selectedJobID: null,
  jobLoadError: null,
  jobCancelPending: false,
  terminalPending: false,
  activityExpanded: false,
  activityTouched: false,
  lastLiveText: '',
  dirtyExpanded: false,
  registryLogsOpen: false,
  dialogAction: null,
  dialogParams: null,
  dialogPreview: null,
  dialogTrigger: null,
  dialogRunPending: false,
  dialogSession: 0,
}

let stateInFlight = null
let releaseInFlight = false
const jobInFlight = new Map()
let eventSource = null
let pollTimer = null
let reconnectTimer = null
let bannerState = { title: '', message: '', output: '', source: '' }

const $ = (id) => document.getElementById(id)
const dom = {}

const ctx = { app, dom }

function request(path, options = {}) {
  return apiRequest(path, { token: app.token, ...options })
}

function errorMessage(error) {
  if (error && typeof error.message === 'string' && error.message) return error.message
  return str(error) || 'Unknown error.'
}
function errorOutput(error) {
  return error && typeof error.output === 'string' && error.output.trim() ? error.output : ''
}

function showBanner(title, error, source = 'action') {
  const message = errorMessage(error)
  const output = errorOutput(error)
  if (
    !dom.errorBanner.hidden &&
    bannerState.title === title &&
    bannerState.message === message &&
    bannerState.output === output
  ) {
    return
  }
  bannerState = { title, message, output, source }
  dom.errorTitle.textContent = title
  dom.errorMessage.textContent = message
  if (output) {
    setTextWithUrls(dom.errorOutput, output)
    dom.errorDetails.open = false
    dom.errorDetails.hidden = false
  } else {
    dom.errorOutput.textContent = ''
    dom.errorDetails.hidden = true
  }
  dom.errorBanner.hidden = false
}
function hideBanner(source) {
  if (source && bannerState.source !== source) return
  dom.errorBanner.hidden = true
  bannerState = { title: '', message: '', output: '', source: '' }
}
function announce(text) {
  if (dom.actionLive.textContent === text) {
    dom.actionLive.textContent = ''
    window.setTimeout(() => {
      dom.actionLive.textContent = text
    }, 25)
  } else {
    dom.actionLive.textContent = text
  }
}

function updateTerminalButton() {
  if (!dom.openTerminal) return
  dom.openTerminal.disabled = !app.token || app.terminalPending
  dom.openTerminal.textContent = app.terminalPending ? 'Opening…' : 'Open terminal'
}

async function handleOpenTerminal() {
  if (!app.token || app.terminalPending) return
  app.terminalPending = true
  updateTerminalButton()
  try {
    const result = await request('/api/terminal/open', { method: 'POST' })
    if (bannerState.source === 'terminal') hideBanner('terminal')
    const name = isRecord(result) && hasText(result.command) ? ` ${result.command}` : ''
    announce(`Opened terminal${name} in the checkout.`)
  } catch (error) {
    showBanner('Could not open terminal', error, 'terminal')
  } finally {
    app.terminalPending = false
    updateTerminalButton()
  }
}

function runningJob() {
  const active = isRecord(app.activeJob) ? app.activeJob : null
  if (active && active.status === 'running') return active
  const snapshotActive = isRecord(app.state?.activity?.active) ? app.state.activity.active : null
  if (
    snapshotActive &&
    snapshotActive.status === 'running' &&
    (!active || active.id !== snapshotActive.id)
  ) {
    return snapshotActive
  }
  return null
}

async function handleReleaseRefresh() {
  if (releaseInFlight || !app.token) return
  releaseInFlight = true
  app.releasePending = true
  ctx.updateReleaseButton()
  try {
    const result = await request('/api/releases/refresh', { method: 'POST' })
    if (isRecord(result) && hasText(result.state)) {
      if (app.state) {
        app.state = {
          ...app.state,
          releases: {
            ...(isRecord(app.state.releases) ? app.state.releases : {}),
            state: result.state,
          },
        }
      }
    } else if (app.state) {
      app.state = {
        ...app.state,
        releases: { ...(isRecord(app.state.releases) ? app.state.releases : {}), state: 'loading' },
      }
    }
    if (bannerState.source === 'release') hideBanner('release')
    ctx.renderReleases()
    announce('Refreshing release status.')
  } catch (error) {
    showBanner('Could not refresh release status', error, 'release')
  } finally {
    releaseInFlight = false
    app.releasePending = false
    ctx.updateReleaseButton()
  }
}

async function handleStorageRefresh() {
  if (app.storagePending || !app.token) return
  app.storagePending = true
  ctx.updateStorageButton()
  try {
    const result = await request('/api/storage/refresh', { method: 'POST' })
    if (app.state) {
      const current = isRecord(app.state.storage) ? app.state.storage : {}
      app.state = {
        ...app.state,
        storage: {
          ...current,
          state: isRecord(result) && hasText(result.state) ? result.state : 'loading',
        },
      }
    }
    if (bannerState.source === 'storage') hideBanner('storage')
    ctx.renderStorage()
    announce('Refreshing storage sizes.')
  } catch (error) {
    showBanner('Could not refresh storage sizes', error, 'storage')
  } finally {
    app.storagePending = false
    ctx.updateStorageButton()
  }
}

function hasJobDetail(job) {
  return (
    isRecord(job) &&
    Object.prototype.hasOwnProperty.call(job, 'output') &&
    Object.prototype.hasOwnProperty.call(job, 'command')
  )
}

function jobTitle(job) {
  if (!isRecord(job)) return 'Job'
  return hasText(job.label)
    ? job.label
    : hasText(job.actionID)
      ? job.actionID
      : hasText(job.id)
        ? job.id
        : 'Job'
}

function jobStatusText(job) {
  if (isRecord(job) && job.status === 'running' && job.cancelling === true) return 'Cancelling…'
  return hasText(job?.status) ? humanize(job.status) : 'Unknown'
}

function jobStatusTone(job) {
  if (isRecord(job) && job.status === 'running' && job.cancelling === true) return 'warning'
  return describeJobStatus(job?.status)
}

function jobElapsedText(job) {
  if (!isRecord(job)) return ''
  let ms
  if (job.status === 'running') {
    const start = Date.parse(job.startedAt)
    if (Number.isFinite(start)) ms = Math.max(0, Date.now() - start)
  } else if (Number.isFinite(job.durationMs) && job.durationMs >= 0) {
    ms = job.durationMs
  } else {
    const start = Date.parse(job.startedAt)
    const end = Date.parse(job.endedAt)
    if (Number.isFinite(start) && Number.isFinite(end)) ms = Math.max(0, end - start)
  }
  return Number.isFinite(ms) ? `Elapsed ${formatDuration(ms)}` : ''
}

function isStaleTerminal(current, incoming) {
  return (
    isRecord(current) &&
    hasText(current.status) &&
    current.status !== 'running' &&
    incoming.status === 'running'
  )
}

function findKnownJob(id) {
  const candidates = [
    app.activeJob,
    app.selectedJob,
    app.state?.activity?.active,
    ...list(app.state?.activity?.recent),
  ].filter((job) => isRecord(job) && job.id === id)
  return candidates.find(hasJobDetail) || candidates[0] || { id, label: id, status: 'unknown' }
}

function selectJob(id, { force = false, expand = true, auto = false } = {}) {
  if (!hasText(id)) return
  const same = app.selectedJobID === id
  if (same && !force && !auto) {
    if (expand) {
      app.activityExpanded = true
      app.activityTouched = true
      renderActivity()
    }
    return
  }
  if (!same) {
    app.selectedJobID = id
    app.selectedJob = findKnownJob(id)
    app.jobLoadError = null
  }
  if (expand && !auto) {
    app.activityExpanded = true
    app.activityTouched = true
  }
  renderActivity()
  if (!app.selectedJob || !hasJobDetail(app.selectedJob) || force) fetchJob(id)
}

function fetchJob(id) {
  if (!hasText(id) || !app.token) return Promise.resolve(null)
  if (jobInFlight.has(id)) return jobInFlight.get(id)
  if (app.selectedJobID === id) {
    app.jobLoadError = null
    renderActivity()
  }
  const pending = request(`/api/jobs/${encodeURIComponent(id)}`)
    .then((job) => {
      if (!isRecord(job) || !hasText(job.id)) {
        throw new ApiError('The dev server returned an invalid job.')
      }
      applyFetchedJob(job)
      return job
    })
    .catch((error) => {
      if (app.selectedJobID === id) {
        app.jobLoadError = { id, message: errorMessage(error), output: errorOutput(error) }
        renderActivity()
      }
      showBanner('Could not load job', error, 'job')
      return null
    })
    .finally(() => {
      jobInFlight.delete(id)
    })
  jobInFlight.set(id, pending)
  return pending
}

function applyFetchedJob(job) {
  const id = job.id
  const trackedActive = id === app.activeJobID || app.activeJob?.id === id
  const trackedSelected = id === app.selectedJobID
  if (!trackedActive && !trackedSelected) return
  let activeChanged = false
  if (trackedActive && !isStaleTerminal(app.activeJob, job)) {
    if (!app.activeJob || app.activeJob.status !== job.status) activeChanged = true
    app.activeJob = job
  }
  if (trackedSelected) {
    if (!isStaleTerminal(app.selectedJob, job)) app.selectedJob = job
    if (app.jobLoadError && app.jobLoadError.id === id) app.jobLoadError = null
  }
  if (activeChanged && job.status !== 'running') {
    ctx.syncActionAvailability()
    ctx.renderServices()
  }
  renderActivity()
}

function applyJobEvent(job) {
  if (!isRecord(job) || !hasText(job.id) || !hasText(job.status)) return
  const id = job.id
  const isActive = id === app.activeJobID
  const isSelected = id === app.selectedJobID
  if (!isActive && !isSelected) return
  let activeChanged = false
  if (isActive) {
    if (app.activeJob && app.activeJob.status !== job.status) activeChanged = true
    app.activeJob = job
  }
  if (isSelected) {
    app.selectedJob = job
    if (app.jobLoadError && app.jobLoadError.id === id) app.jobLoadError = null
  }
  if (activeChanged && job.status !== 'running') {
    ctx.syncActionAvailability()
    ctx.renderServices()
    refreshState()
  }
  renderActivity()
}

function adoptStartedJob(job) {
  if (!isRecord(job) || !hasText(job.id)) return
  app.activeJob = job
  app.activeJobID = job.id
  app.selectedJob = job
  app.selectedJobID = job.id
  app.jobLoadError = null
  app.activityExpanded = true
  app.activityTouched = true
  renderActivity()
  ctx.syncActionAvailability()
  ctx.renderServices()
}

function updateActivityOutput(jobId, text) {
  const pre = dom.activityOutput
  const changed = pre.textContent !== text
  const newJob = pre.dataset.jobId !== jobId
  if (!changed && !newJob) return
  const nearBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight <= 24
  if (changed) setTextWithUrls(pre, text)
  pre.dataset.jobId = jobId
  if (newJob || nearBottom) pre.scrollTop = pre.scrollHeight
}

function scrollOutputToBottom() {
  dom.activityOutput.scrollTop = dom.activityOutput.scrollHeight
}

function buildJobChip(job) {
  const id = str(job.id)
  const status = jobStatusText(job)
  const label = jobTitle(job)
  return h(
    'button',
    {
      type: 'button',
      class: 'job-chip',
      dataset: { jobId: id, focusKey: `job-${id}` },
      'aria-pressed': id === app.selectedJobID ? 'true' : 'false',
      title: `View ${label} · ${status}${hasText(job.startedAt) ? ` · ${formatDateTime(job.startedAt)}` : ''}`,
    },
    h('span', {
      class: 'status-dot',
      dataset: { tone: jobStatusTone(job) },
      'aria-hidden': 'true',
    }),
    h('span', { class: 'job-chip-label' }, label),
    h('span', { class: 'job-chip-state' }, status)
  )
}

function updateActivityLive() {
  const running = runningJob()
  const selected = app.selectedJob
  let text
  if (running) {
    text =
      selected && selected.id === running.id
        ? `${jobTitle(running)}: ${jobStatusText(running).toLowerCase()}.`
        : `Active job ${jobTitle(running)}: ${jobStatusText(running).toLowerCase()}.`
  } else if (selected) {
    const suffix =
      selected.status === 'failed' && selected.exitCode !== null && selected.exitCode !== undefined
        ? `, exit code ${selected.exitCode}`
        : ''
    text = `${jobTitle(selected)}: ${jobStatusText(selected).toLowerCase()}${suffix}.`
  } else {
    text = 'No active job.'
  }
  if (text === app.lastLiveText) return
  app.lastLiveText = text
  dom.activityLive.textContent = text
}

function renderActivity() {
  const selected = app.selectedJob
  const running = runningJob()
  dom.activity.dataset.mode = app.activityExpanded ? 'expanded' : 'collapsed'
  dom.activityToggle.textContent = app.activityExpanded ? 'Collapse' : 'Expand'
  dom.activityToggle.setAttribute('aria-expanded', app.activityExpanded ? 'true' : 'false')

  dom.activityTitle.textContent = selected ? jobTitle(selected) : 'No recent jobs'
  setStateText(
    dom.activityStatus,
    selected ? jobStatusText(selected) : 'Idle',
    selected ? jobStatusTone(selected) : 'neutral'
  )
  dom.activityElapsed.textContent = jobElapsedText(selected)
  dom.activityElapsed.title = selected?.startedAt
    ? `Started ${formatDateTime(selected.startedAt)}`
    : ''

  const canCancel = Boolean(
    selected && selected.status === 'running' && selected.cancellable === true
  )
  const cancelling = app.jobCancelPending || selected?.cancelling === true
  dom.activityCancel.hidden = !canCancel
  dom.activityCancel.disabled = !canCancel || cancelling
  dom.activityCancel.textContent = cancelling ? 'Cancelling…' : 'Cancel job'
  dom.activityCancel.title = canCancel && cancelling ? 'Waiting for the job to stop.' : ''
  dom.activityViewActive.hidden = !(running && (!selected || running.id !== selected.id))

  const recent = []
  const addRecent = (job) => {
    if (isRecord(job) && hasText(job.id) && !recent.some((entry) => entry.id === job.id))
      recent.push(job)
  }
  if (running) addRecent(running)
  for (const job of list(app.state?.activity?.recent)) addRecent(job)
  if (selected) addRecent(selected)
  replace(
    dom.activityRecent,
    recent.length
      ? recent.map(buildJobChip)
      : h('span', { class: 'muted activity-empty' }, 'Recent jobs will appear here.')
  )

  const loadError = selected && app.jobLoadError?.id === selected.id ? app.jobLoadError : null
  let commandText = 'No command selected.'
  let outputText = 'No job selected. Run an action or choose a recent job to view its output.'
  let exitText = ''
  let timeText = ''
  if (selected) {
    const detail = hasJobDetail(selected)
    if (detail) commandText = hasText(selected.command) ? selected.command : 'No command reported.'
    else if (loadError) commandText = 'Command unavailable.'
    else commandText = 'Loading command…'
    if (detail) {
      if (typeof selected.output === 'string') outputText = selected.output
      else if (selected.output !== undefined && selected.output !== null)
        outputText = formatValue(selected.output)
      else outputText = ''
      if (selected.status === 'running' && outputText === '') outputText = 'Waiting for output…'
      else if (outputText === '' && selected.status !== 'running') outputText = 'No output.'
    } else if (loadError) {
      outputText = `Output unavailable: ${loadError.message}`
    } else {
      outputText = 'Loading job details…'
    }
    const exitParts = []
    if (selected.exitCode !== null && selected.exitCode !== undefined)
      exitParts.push(`Exit code ${selected.exitCode}`)
    if (hasText(selected.signal)) exitParts.push(`Signal ${selected.signal}`)
    if (selected.status === 'running')
      exitParts.push(selected.cancelling === true ? 'Cancellation requested' : 'Running')
    else if (hasText(selected.endedAt)) exitParts.push(`Ended ${formatDateTime(selected.endedAt)}`)
    exitText = exitParts.join(' · ')
    if (hasText(selected.startedAt)) timeText = `Started ${formatDateTime(selected.startedAt)}`
  }
  dom.activityCommand.textContent = commandText
  dom.activityCommand.title =
    selected && hasJobDetail(selected) && hasText(selected.command) ? selected.command : ''
  updateActivityOutput(selected ? str(selected.id) : '', outputText)
  dom.activityExit.textContent = exitText
  dom.activityTime.textContent = timeText
  updateActivityLive()
}

function updateElapsed() {
  const selected = app.selectedJob
  if (!selected || selected.status !== 'running') return
  const text = jobElapsedText(selected)
  if (dom.activityElapsed.textContent !== text) dom.activityElapsed.textContent = text
}

function toggleActivity() {
  app.activityExpanded = !app.activityExpanded
  app.activityTouched = true
  renderActivity()
  if (app.activityExpanded) scrollOutputToBottom()
}

function viewActiveJob() {
  const running = runningJob()
  if (running) selectJob(running.id, { force: true, expand: true })
}

async function handleCancelJob() {
  const job = app.selectedJob
  if (!job || job.status !== 'running' || job.cancellable !== true || app.jobCancelPending) return
  app.jobCancelPending = true
  renderActivity()
  try {
    const result = await request(`/api/jobs/${encodeURIComponent(job.id)}/cancel`, {
      method: 'POST',
    })
    const updated = isRecord(result?.job) ? result.job : null
    if (updated) {
      if (updated.id === app.activeJobID) app.activeJob = updated
      if (updated.id === app.selectedJobID) app.selectedJob = updated
      renderActivity()
    }
    announce(`${jobTitle(job)}: cancellation requested.`)
  } catch (error) {
    showBanner('Could not cancel job', error, 'job')
    fetchJob(job.id)
  } finally {
    app.jobCancelPending = false
    renderActivity()
  }
}

function reconcileActiveFromSnapshot(snapshot) {
  const activity = isRecord(snapshot.activity) ? snapshot.activity : {}
  const snapshotActive =
    isRecord(activity.active) && hasText(activity.active.id) ? activity.active : null
  const previousActiveID = app.activeJobID
  if (snapshotActive) {
    if (!app.activeJob || app.activeJob.id !== snapshotActive.id) {
      const followsActive = !app.selectedJobID || app.selectedJobID === previousActiveID
      app.activeJob = snapshotActive
      app.activeJobID = snapshotActive.id
      if (followsActive) selectJob(snapshotActive.id, { expand: false, auto: true })
    } else {
      app.activeJobID = snapshotActive.id
      if (app.activeJob.status === 'running')
        app.activeJob = { ...app.activeJob, ...snapshotActive }
    }
  } else if (app.activeJob) {
    if (app.activeJob.status === 'running') {
      if (!jobInFlight.has(app.activeJob.id)) fetchJob(app.activeJob.id)
    } else {
      app.activeJob = null
      app.activeJobID = null
    }
  } else {
    app.activeJobID = null
  }
}

function applyState(snapshot) {
  const incoming = Date.parse(snapshot.generatedAt)
  const current = app.state ? Date.parse(app.state.generatedAt) : NaN
  if (Number.isFinite(incoming) && Number.isFinite(current) && incoming < current) return
  app.state = snapshot
  app.stateUnavailable = ''
  reconcileActiveFromSnapshot(snapshot)
  if (!app.selectedJobID) {
    const recent = list(snapshot.activity?.recent).filter(isRecord)
    const latest = recent.find((job) => hasText(job.id))
    if (latest) selectJob(latest.id, { expand: true, auto: true })
    else if (!app.activityTouched) app.activityExpanded = false
  }
  renderAll()
}

function renderAll() {
  ctx.renderHeader()
  ctx.renderOverview()
  ctx.renderServices()
  ctx.renderVersions()
  ctx.renderStorage()
  ctx.renderReleases()
  ctx.syncActionAvailability()
  renderActivity()
  ctx.renderFooter()
}

async function refreshState() {
  if (!app.token) return null
  if (stateInFlight) return stateInFlight
  app.stateLoading = true
  ctx.updateRefreshButton()
  const tokenAtStart = app.token
  stateInFlight = (async () => {
    try {
      const snapshot = await request('/api/state')
      if (tokenAtStart !== app.token) return null
      if (!isRecord(snapshot)) throw new ApiError('The state response was not valid.')
      applyState(snapshot)
      if (bannerState.source === 'state') hideBanner('state')
      return snapshot
    } catch (error) {
      if (tokenAtStart === app.token) {
        showBanner('Could not refresh state', error, 'state')
        if (!app.state) ctx.renderUnavailable(errorMessage(error))
      }
      return null
    } finally {
      stateInFlight = null
      app.stateLoading = false
      ctx.updateRefreshButton()
    }
  })()
  return stateInFlight
}

async function loadCatalog() {
  app.catalogLoading = true
  app.catalogError = null
  ctx.renderActions()
  ctx.syncActionAvailability()
  try {
    const data = await request('/api/catalog')
    if (!isRecord(data) || !Array.isArray(data.actions)) {
      throw new ApiError('The action catalog response was not valid.')
    }
    app.catalog = data
    app.catalogLoading = false
    ctx.renderActions()
    ctx.syncActionAvailability()
    ctx.renderServices()
    if (bannerState.source === 'catalog') hideBanner('catalog')
  } catch (error) {
    app.catalogLoading = false
    app.catalogError = { message: errorMessage(error), output: errorOutput(error) }
    showBanner('Action catalog unavailable', error, 'catalog')
    ctx.renderActions()
    ctx.syncActionAvailability()
    ctx.renderServices()
  }
}

function setConnection(state, text) {
  dom.connection.dataset.state = state
  dom.connectionText.textContent = text
}

function clearPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function startPolling() {
  clearPolling()
  pollTimer = window.setInterval(() => {
    if (!app.token) return
    if (!eventSource || eventSource.readyState !== EventSource.OPEN) {
      refreshState()
      const active = runningJob()
      if (active && hasText(active.id)) fetchJob(active.id)
    }
  }, app.refreshMs)
}

function connectEvents() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
  if (eventSource) {
    eventSource.close()
    eventSource = null
  }
  if (typeof EventSource !== 'function') {
    setConnection('disconnected', 'Live updates disconnected')
    return
  }
  setConnection('connecting', 'Connecting…')
  const source = new EventSource(`/api/events?token=${encodeURIComponent(app.token)}`)
  eventSource = source
  source.addEventListener('open', () => {
    if (eventSource !== source) return
    setConnection('live', 'Live updates')
    refreshState()
    const ids = new Set([app.selectedJobID, app.activeJobID].filter(hasText))
    for (const id of ids) fetchJob(id)
  })
  source.addEventListener('error', () => {
    if (eventSource !== source) return
    setConnection('disconnected', 'Live updates disconnected')
    if (source.readyState === EventSource.CLOSED) {
      reconnectTimer = window.setTimeout(
        () => {
          reconnectTimer = null
          if (eventSource === source && app.token) connectEvents()
        },
        Math.max(app.refreshMs, 1000)
      )
    }
  })
  source.addEventListener('snapshot', (event) => {
    if (eventSource !== source) return
    try {
      const snapshot = JSON.parse(event.data)
      if (isRecord(snapshot)) applyState(snapshot)
    } catch {
      // Ignore a malformed snapshot; the next one will replace it.
    }
  })
  source.addEventListener('job', (event) => {
    if (eventSource !== source) return
    try {
      const job = JSON.parse(event.data)
      if (isRecord(job)) applyJobEvent(job)
    } catch {
      // Ignore a malformed job frame.
    }
  })
  source.addEventListener('notice', (event) => {
    if (eventSource !== source) return
    try {
      const notice = JSON.parse(event.data)
      if (!isRecord(notice) || !hasText(notice.message)) return
      showBanner(
        hasText(notice.title) ? notice.title : 'Action failed',
        { message: notice.message },
        hasText(notice.source) ? notice.source : 'action'
      )
    } catch {
      // Ignore a malformed notice frame.
    }
  })
}

async function boot() {
  if (app.booting) return
  app.booting = true
  ctx.updateRefreshButton()
  clearPolling()
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
  if (eventSource) {
    eventSource.close()
    eventSource = null
  }
  setConnection('connecting', 'Connecting…')
  try {
    const bootstrap = await request('/api/bootstrap', { auth: false })
    if (!isRecord(bootstrap) || !hasText(bootstrap.token)) {
      throw new ApiError('The dev server did not return a session token.')
    }
    app.token = bootstrap.token
    app.bootstrap = bootstrap
    const ms = Number(bootstrap.refreshMs)
    app.refreshMs = Number.isFinite(ms) && ms > 0 ? Math.max(50, ms) : 4000
    hideBanner('boot')
    ctx.renderFooter()
    await Promise.all([loadCatalog(), refreshState()])
    connectEvents()
    startPolling()
    app.booting = false
    ctx.updateRefreshButton()
    updateTerminalButton()
  } catch (error) {
    app.booting = false
    app.token = ''
    app.bootstrap = null
    app.state = null
    app.catalogLoading = false
    app.catalogError = { message: errorMessage(error), output: errorOutput(error) }
    setConnection('disconnected', 'Not connected')
    showBanner('Could not start Clara Dev', error, 'boot')
    ctx.renderUnavailable(errorMessage(error))
    ctx.renderActions()
    ctx.renderFooter()
    ctx.updateRefreshButton()
    updateTerminalButton()
  }
}

function onDocumentClick(event) {
  const origin = event.target instanceof Element ? event.target : null
  if (!origin) return
  const button = origin.closest('button')
  if (!button || button.disabled) return
  if (button.id === 'refresh-button') {
    if (!app.token) boot()
    else refreshState()
    return
  }
  if (button.id === 'open-terminal') {
    handleOpenTerminal()
    return
  }
  if (button.id === 'releases-refresh') {
    handleReleaseRefresh()
    return
  }
  if (button.id === 'storage-refresh') {
    handleStorageRefresh()
    return
  }
  if (button.id === 'error-dismiss') {
    hideBanner()
    return
  }
  if (button.hasAttribute('data-retry-catalog')) {
    if (app.token) loadCatalog()
    else boot()
    return
  }
  if (button.hasAttribute('data-toggle-files')) {
    app.dirtyExpanded = !app.dirtyExpanded
    ctx.renderOverview()
    return
  }
  if (button.hasAttribute('data-run-action')) {
    ctx.handleRunActionClick(button)
    return
  }
  if (button.id === 'activity-cancel') {
    handleCancelJob()
    return
  }
  if (button.id === 'activity-toggle') {
    toggleActivity()
    return
  }
  if (button.id === 'activity-view-active') {
    viewActiveJob()
    return
  }
  if (button.hasAttribute('data-job-id')) {
    const id = button.dataset.jobId
    if (hasText(id)) selectJob(id, { force: true })
    return
  }
  if (button.hasAttribute('data-modal-cancel')) {
    if (!app.dialogRunPending) dom.dialog.close()
    return
  }
  if (button.hasAttribute('data-modal-confirm')) {
    ctx.confirmDialogRun()
  }
}

function init() {
  Object.assign(dom, {
    headerContext: $('header-context'),
    connection: $('connection'),
    connectionText: $('connection-text'),
    openTerminal: $('open-terminal'),
    refreshButton: $('refresh-button'),
    errorBanner: $('error-banner'),
    errorTitle: $('error-title'),
    errorMessage: $('error-message'),
    errorDetails: $('error-details'),
    errorOutput: $('error-output'),
    generatedAt: $('generated-at'),
    overview: $('overview'),
    services: $('services'),
    versions: $('versions'),
    storage: $('storage'),
    storageMeta: $('storage-meta'),
    storageRefresh: $('storage-refresh'),
    releases: $('releases'),
    releasesRefresh: $('releases-refresh'),
    actions: $('actions'),
    productionActions: $('production-actions'),
    footerMeta: $('footer-meta'),
    activity: $('activity'),
    activityTitle: $('activity-title'),
    activityStatus: $('activity-status'),
    activityElapsed: $('activity-elapsed'),
    activityViewActive: $('activity-view-active'),
    activityCancel: $('activity-cancel'),
    activityToggle: $('activity-toggle'),
    activityRecent: $('activity-recent'),
    activityCommand: $('activity-command'),
    activityOutput: $('activity-output'),
    activityExit: $('activity-exit'),
    activityTime: $('activity-time'),
    activityLive: $('activity-live'),
    actionLive: $('action-live'),
    dialog: $('confirm-dialog'),
  })
  Object.assign(ctx, {
    request,
    showBanner,
    announce,
    errorMessage,
    errorOutput,
    runningJob,
    jobTitle,
    adoptStartedJob,
    refreshState,
  })
  Object.assign(ctx, createRenderer(ctx), createActions(ctx))
  initTabs({
    tablist: $('console-tabs'),
    panels: document.querySelectorAll('[data-tab-panel]'),
    page: $('page'),
  })
  document.addEventListener('click', onDocumentClick)
  dom.actions.addEventListener('submit', ctx.onActionSubmit)
  dom.productionActions.addEventListener('submit', ctx.onActionSubmit)
  dom.dialog.addEventListener('cancel', ctx.onDialogCancel)
  dom.dialog.addEventListener('close', ctx.onDialogClose)
  dom.dialog.addEventListener('change', ctx.onDialogChange)
  window.setInterval(updateElapsed, 1000)
  ctx.updateRefreshButton()
  ctx.updateReleaseButton()
  ctx.updateStorageButton()
  updateTerminalButton()
  boot()
}

init()
