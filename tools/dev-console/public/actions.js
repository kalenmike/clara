// Action availability, preview confirmation, execution, and modal behavior.

import { ApiError } from './api.js'
import {
  effectInfo,
  formatValue,
  h,
  hasText,
  humanize,
  isRecord,
  list,
  normalizeEffect,
  noticeBox,
  registryButtonDefs,
  registryKeyByAction,
  runningStates,
  serviceActionIds,
  skeleton,
  startingStates,
  stoppedStates,
  stoppingStates,
  str,
  urlTextNode,
} from './ui.js'

const routineControlReasons = new Set([
  'The service is already starting.',
  'Wait for the service to finish stopping.',
  'The service is already running.',
  'The service is already stopping.',
  'Wait for the service to finish starting.',
  'The service is not running.',
  'The service is still starting.',
  'The service is still stopping.',
  'The dev registry is already running here.',
  'The dev registry is already running elsewhere.',
  'The dev registry is already starting.',
  'Wait for the dev registry to finish stopping.',
  'The dev registry is already stopping.',
  'Wait for the dev registry to finish changing state.',
  'The dev registry is not running.',
])

function isRoutineControlReason(reason) {
  return routineControlReasons.has(str(reason))
}

export function createActions(ctx) {
  const { app, dom } = ctx
  const request = (...args) => ctx.request(...args)
  const showBanner = (...args) => ctx.showBanner(...args)
  const announce = (...args) => ctx.announce(...args)
  const errorMessage = (...args) => ctx.errorMessage(...args)
  const errorOutput = (...args) => ctx.errorOutput(...args)
  const runningJob = (...args) => ctx.runningJob(...args)
  const jobTitle = (...args) => ctx.jobTitle(...args)
  const renderServices = (...args) => ctx.renderServices(...args)
  const catalogActionById = (...args) => ctx.catalogActionById(...args)
  const adoptStartedJob = (...args) => ctx.adoptStartedJob(...args)
  const refreshState = (...args) => ctx.refreshState(...args)

  function baseActionBlocker(action) {
    if (!app.token) return 'The console is not connected to the dev server yet.'
    if (app.catalogLoading) return 'The action catalog is still loading.'
    if (!action) return 'This action is not in the current catalog.'
    if (!app.state) return 'Checkout state is still loading.'
    const id = str(action.id)
    const installed = isRecord(app.state.clara) && app.state.clara.installed === true
    const needsClara =
      id === 'clara.start' ||
      id === 'clara.stop' ||
      id === 'clara.restart' ||
      id.startsWith('clara.service.')
    if (needsClara && !installed) return 'Clara is not installed.'
    const job = runningJob()
    if (job) {
      return `A job is running (${jobTitle(job)}). Wait for it to finish before starting another action.`
    }
    return ''
  }

  function serviceStateBlocker(service, verb) {
    const state = str(service?.state).toLowerCase()
    if (verb === 'start') {
      if (startingStates.has(state)) return 'The service is already starting.'
      if (stoppingStates.has(state)) return 'Wait for the service to finish stopping.'
      if (runningStates.has(state)) return 'The service is already running.'
      return ''
    }
    if (verb === 'stop') {
      if (stoppingStates.has(state)) return 'The service is already stopping.'
      if (startingStates.has(state)) return 'Wait for the service to finish starting.'
      if (stoppedStates.has(state)) return 'The service is not running.'
      return ''
    }
    if (verb === 'restart') {
      if (startingStates.has(state)) return 'The service is still starting.'
      if (stoppingStates.has(state)) return 'The service is still stopping.'
      if (stoppedStates.has(state)) return 'The service is not running.'
    }
    return ''
  }

  function serviceNameSupported(serviceName) {
    const action = catalogActionById(serviceActionIds.start)
    const param = list(action?.params).find((item) => isRecord(item) && item.name === 'service')
    const options = list(param?.options)
    if (!options.length) return true
    return options.some(
      (option) => (isRecord(option) ? str(option.value) : str(option)) === serviceName
    )
  }

  function serviceActionReasons(service) {
    const name = str(service?.name)
    const supported = serviceNameSupported(name)
    const unsupported = `The action catalog does not expose controls for the ${name} service.`
    const reasons = {}
    for (const verb of ['start', 'stop', 'restart']) {
      const action = catalogActionById(serviceActionIds[verb])
      reasons[verb] =
        baseActionBlocker(action) || (!supported ? unsupported : serviceStateBlocker(service, verb))
    }
    return reasons
  }

  function registryDisplay(registry) {
    const state = str(registry?.state).toLowerCase()
    if (state === 'running') {
      return registry?.managed === true
        ? { key: 'running-here', label: 'Running here', tone: 'success' }
        : { key: 'running-elsewhere', label: 'Running elsewhere', tone: 'info' }
    }
    if (state === 'external') return { key: 'external', label: 'Running elsewhere', tone: 'info' }
    if (state === 'starting') return { key: 'starting', label: 'Starting', tone: 'warning' }
    if (state === 'stopping') return { key: 'stopping', label: 'Stopping', tone: 'warning' }
    if (state === 'failed') return { key: 'failed', label: 'Failed', tone: 'danger' }
    if (state === 'stopped') return { key: 'stopped', label: 'Stopped', tone: 'neutral' }
    return {
      key: state || 'unknown',
      label: hasText(state) ? humanize(state) : 'Unknown',
      tone: 'neutral',
    }
  }

  function registryControlReasons(rawRegistry) {
    const registry = isRecord(rawRegistry) ? rawRegistry : null
    const state = str(registry?.state).toLowerCase()
    const managed = registry?.managed === true
    const external = state === 'external' || (state === 'running' && !managed)
    const runningHere = state === 'running' && managed
    const transitional = state === 'starting' || state === 'stopping'
    const configBlock = hasText(registry?.configError)
      ? 'Fix the registry configuration error first.'
      : ''
    const noUrl = !hasText(registry?.url) ? 'Configure a dev registry URL first.' : ''
    const reasons = {}
    for (const def of registryButtonDefs) {
      const action = catalogActionById(def.id)
      let reason = baseActionBlocker(action)
      if (!reason && !registry) reason = 'Registry state is unavailable.'
      if (!reason) {
        if (def.key === 'start') {
          if (configBlock) reason = configBlock
          else if (noUrl) reason = noUrl
          else if (runningHere) reason = 'The dev registry is already running here.'
          else if (external) reason = 'The dev registry is already running elsewhere.'
          else if (state === 'starting') reason = 'The dev registry is already starting.'
          else if (state === 'stopping') reason = 'Wait for the dev registry to finish stopping.'
        } else if (def.key === 'startBuild') {
          if (configBlock) reason = configBlock
          else if (noUrl) reason = noUrl
          else if (external) {
            reason =
              'A registry server is running elsewhere. Stop it before rebuilding and serving here.'
          } else if (runningHere) {
            reason =
              'The dev registry is already running here. Stop it before rebuilding and serving.'
          } else if (state === 'starting') reason = 'The dev registry is already starting.'
          else if (state === 'stopping') reason = 'Wait for the dev registry to finish stopping.'
        } else if (def.key === 'rebuild') {
          if (transitional) reason = 'Wait for the dev registry to finish changing state.'
        } else if (def.key === 'stop') {
          if (external) {
            reason =
              'The registry is running elsewhere and is not managed by this console, so it will not be stopped here.'
          } else if (!managed || state === 'stopped' || state === 'failed') {
            reason = 'The dev registry is not running.'
          } else if (state === 'stopping') {
            reason = 'The dev registry is already stopping.'
          }
        }
      }
      reasons[def.key] = reason
    }
    return reasons
  }

  function runActionBlocker(actionId, params) {
    const action = catalogActionById(actionId)
    const base = baseActionBlocker(action)
    if (base) return base
    if (actionId.startsWith('clara.service.')) {
      const serviceName = str(params?.service)
      const services = list(app.state?.clara?.services).filter(isRecord)
      const service = services.find((item) => item.name === serviceName)
      if (!service) return `Service ${serviceName} is not reported.`
      if (!serviceNameSupported(serviceName)) {
        return `The action catalog does not expose controls for the ${serviceName} service.`
      }
      return serviceStateBlocker(service, actionId.split('.').pop())
    }
    if (actionId.startsWith('registry.')) {
      const key = registryKeyByAction[actionId]
      return registryControlReasons(app.state?.registry)[key] || ''
    }
    return ''
  }

  function applyAvailability(button, reason, reasonElement = null) {
    if (!button) return
    const pending = button.dataset.pending === 'true'
    button.disabled = Boolean(reason) || pending
    if (reason) {
      button.title = reason
      if (reasonElement && reasonElement.id)
        button.setAttribute('aria-describedby', reasonElement.id)
    } else {
      button.removeAttribute('title')
      button.removeAttribute('aria-describedby')
    }
  }

  function setPending(button, text) {
    if (!button) return
    if (!button.dataset.baseLabel) button.dataset.baseLabel = button.textContent
    button.dataset.pending = 'true'
    button.textContent = text
    button.disabled = true
    button.classList.add('is-busy')
    button.setAttribute('aria-busy', 'true')
  }

  function clearPending(button) {
    if (!button) return
    delete button.dataset.pending
    button.classList.remove('is-busy')
    button.removeAttribute('aria-busy')
    if (button.dataset.baseLabel) button.textContent = button.dataset.baseLabel
    button.disabled = false
  }

  function syncActionAvailability() {
    for (const container of [dom.actions, dom.productionActions]) {
      if (!container) continue
      for (const form of container.querySelectorAll('form.action-item')) {
        const action = catalogActionById(form.dataset.actionId)
        if (!action) continue
        const row = form.closest('tr.action-row')
        const submit = row
          ? row.querySelector('button[type="submit"]')
          : form.querySelector('button[type="submit"]')
        const reasonElement = row
          ? row.querySelector('.control-reason')
          : form.querySelector('.control-reason')
        const reason = baseActionBlocker(action)
        applyAvailability(submit, reason, reasonElement)
        if (reasonElement) {
          reasonElement.textContent = reason
          reasonElement.hidden = !reason
        }
      }
    }
  }

  function normalizeFormParams(form, action) {
    const params = {}
    for (const param of list(action.params)) {
      if (!isRecord(param) || !hasText(param.name)) continue
      const control = form.elements.namedItem(param.name)
      if (!control || control instanceof RadioNodeList) continue
      const type =
        param.type === 'boolean'
          ? 'boolean'
          : param.type === 'select'
            ? 'select'
            : param.type === 'version'
              ? 'version'
              : 'text'
      if (type === 'boolean') {
        params[param.name] = control.checked === true
        continue
      }
      const value = str(control.value)
      if (type === 'select') {
        if (!param.required && value === '') continue
        params[param.name] = value
      } else {
        const trimmed = value.trim()
        if (!param.required && trimmed === '') continue
        params[param.name] = trimmed
      }
    }
    return params
  }

  function rebuildModalHeader(action) {
    const label = hasText(action.label) ? action.label : str(action.id)
    const description = hasText(action.description) ? action.description : ''
    if (description) dom.dialog.setAttribute('aria-describedby', 'modal-desc')
    else dom.dialog.removeAttribute('aria-describedby')
    return h(
      'div',
      { class: 'modal-head' },
      h('h2', { class: 'modal-title', id: 'modal-title', tabindex: '-1' }, label),
      description ? h('p', { class: 'modal-desc', id: 'modal-desc' }, description) : null
    )
  }

  function focusModalStart() {
    const target = dom.dialog.querySelector('[data-modal-cancel]')
    if (target) target.focus({ preventScroll: true })
  }

  function renderModalLoading(action) {
    dom.dialog.replaceChildren(
      rebuildModalHeader(action),
      h('div', { class: 'modal-body' }, skeleton('modal', 'Preparing preview…')),
      h(
        'div',
        { class: 'modal-foot' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            'data-modal-cancel': '',
            'data-focus-key': 'modal-cancel',
          },
          'Cancel'
        )
      )
    )
  }

  function renderModalError(action, error, heading) {
    const body = h('div', { class: 'modal-body' })
    body.append(noticeBox('danger', heading, h('p', null, errorMessage(error))))
    const output = errorOutput(error)
    if (output) {
      body.append(
        h(
          'div',
          { class: 'preview-block' },
          h(
            'span',
            { class: 'field-label' },
            heading === 'Preview failed' ? 'Dry-run output' : 'Output'
          ),
          h('pre', { class: 'output modal-output', tabindex: '0' }, output)
        )
      )
    }
    dom.dialog.replaceChildren(
      rebuildModalHeader(action),
      body,
      h(
        'div',
        { class: 'modal-foot' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            'data-modal-cancel': '',
            'data-focus-key': 'modal-cancel',
          },
          'Close'
        )
      )
    )
    focusModalStart()
  }

  function renderModalPreview(action, preview) {
    const effectKey = normalizeEffect(action.effect)
    const production = action.effect === 'production'
    const body = h('div', { class: 'modal-body' })
    const effectsText = hasText(preview.effects) ? preview.effects : effectInfo[effectKey].blurb
    body.append(
      h(
        'dl',
        { class: 'preview-meta' },
        h('div', null, h('dt', { class: 'field-label' }, 'Effects'), h('dd', null, effectsText))
      )
    )
    const commands = [str(preview.command), str(preview.followUpCommand)].filter(hasText)
    body.append(
      h(
        'div',
        { class: 'preview-block' },
        h(
          'span',
          { class: 'field-label' },
          commands.length > 1 ? 'Exact commands' : 'Exact command'
        ),
        h(
          'pre',
          { class: 'output command-output', tabindex: '0' },
          urlTextNode(commands.length ? commands.join('\n') : 'No command reported.')
        )
      )
    )
    if (hasText(preview.warning)) body.append(noticeBox('warning', 'Warning:', preview.warning))
    if (preview.output !== undefined && preview.output !== null) {
      const exitNote =
        preview.exitCode !== undefined && preview.exitCode !== null
          ? ` · exit code ${preview.exitCode}`
          : ''
      const outputText =
        typeof preview.output === 'string' ? preview.output : formatValue(preview.output)
      body.append(
        h(
          'div',
          { class: 'preview-block' },
          h('span', { class: 'field-label' }, `Dry-run output${exitNote}`),
          h(
            'pre',
            { class: 'output modal-output', tabindex: '0' },
            urlTextNode(outputText || '(No output.)')
          )
        )
      )
    }
    if (production) {
      const check = h('input', { type: 'checkbox', id: 'modal-production-check' })
      check.setAttribute('aria-describedby', 'modal-guard-desc')
      body.append(
        h(
          'div',
          { class: 'guard' },
          h(
            'p',
            { id: 'modal-guard-desc' },
            'This publishes or deploys changes outside this checkout. Review the command and dry-run output before continuing.'
          ),
          h(
            'label',
            { class: 'guard-check', for: 'modal-production-check' },
            check,
            h('span', null, 'I understand this publishes or deploys changes')
          )
        )
      )
    }
    const confirm = h(
      'button',
      {
        type: 'button',
        class: `btn btn-${effectKey}`,
        'data-modal-confirm': '',
        'data-focus-key': 'modal-confirm',
        disabled: production,
        title: production ? 'Tick the acknowledgement checkbox first.' : null,
        'aria-describedby': production ? 'modal-guard-desc' : null,
      },
      'Confirm and run'
    )
    dom.dialog.replaceChildren(
      rebuildModalHeader(action),
      body,
      h(
        'div',
        { class: 'modal-foot' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            'data-modal-cancel': '',
            'data-focus-key': 'modal-cancel',
          },
          'Cancel'
        ),
        confirm
      )
    )
    focusModalStart()
  }

  function updateModalConfirmGuard() {
    const check = dom.dialog.querySelector('#modal-production-check')
    const confirm = dom.dialog.querySelector('[data-modal-confirm]')
    if (!check || !confirm) return
    confirm.disabled = !check.checked
    if (check.checked) confirm.removeAttribute('title')
    else confirm.title = 'Tick the acknowledgement checkbox first.'
  }

  async function openConfirmDialog(action, params, trigger) {
    if (dom.dialog.open) return
    app.dialogSession += 1
    const session = app.dialogSession
    app.dialogAction = action
    app.dialogParams = params
    app.dialogPreview = null
    app.dialogTrigger = trigger
    app.dialogRunPending = false
    setPending(trigger, 'Preparing preview…')
    renderModalLoading(action)
    dom.dialog.showModal()
    try {
      const preview = await request(`/api/actions/${encodeURIComponent(action.id)}/preview`, {
        method: 'POST',
        body: { params },
      })
      if (session !== app.dialogSession || !dom.dialog.open) return
      clearPending(trigger)
      syncActionAvailability()
      if (!isRecord(preview) || !hasText(preview.previewID)) {
        throw new ApiError('The preview response did not include a preview ID.')
      }
      app.dialogPreview = preview
      renderModalPreview(action, preview)
    } catch (error) {
      if (session !== app.dialogSession || !dom.dialog.open) return
      clearPending(trigger)
      syncActionAvailability()
      renderModalError(action, error, 'Preview failed')
    }
  }

  async function runWithoutConfirmation(action, params, trigger) {
    setPending(trigger, 'Running…')
    try {
      const result = await request(`/api/actions/${encodeURIComponent(action.id)}/run`, {
        method: 'POST',
        body: { params },
      })
      clearPending(trigger)
      handleRunResult(action, result)
    } catch (error) {
      clearPending(trigger)
      if (trigger && trigger.hasAttribute('data-run-action')) renderServices()
      syncActionAvailability()
      showBanner(
        `Could not run ${hasText(action.label) ? action.label : action.id}`,
        error,
        'action'
      )
    }
  }

  function requestAction(action, params, trigger) {
    const confirmation = hasText(action.confirmation) ? action.confirmation : 'preview'
    if (confirmation === 'none') runWithoutConfirmation(action, params, trigger)
    else openConfirmDialog(action, params, trigger)
  }

  async function confirmDialogRun() {
    if (!app.dialogAction || !app.dialogPreview || app.dialogRunPending || !dom.dialog.open) return
    const action = app.dialogAction
    const preview = app.dialogPreview
    const params = app.dialogParams
    const session = app.dialogSession
    if (action.effect === 'production') {
      const check = dom.dialog.querySelector('#modal-production-check')
      if (!check || !check.checked) return
    }
    if (!hasText(preview.previewID)) return
    app.dialogRunPending = true
    const confirm = dom.dialog.querySelector('[data-modal-confirm]')
    const cancel = dom.dialog.querySelector('[data-modal-cancel]')
    if (confirm) setPending(confirm, 'Running…')
    if (cancel) {
      cancel.disabled = true
      cancel.title = 'The action is being submitted.'
    }
    try {
      const result = await request(`/api/actions/${encodeURIComponent(action.id)}/run`, {
        method: 'POST',
        body: { params, previewID: preview.previewID },
      })
      app.dialogRunPending = false
      if (session === app.dialogSession && dom.dialog.open) dom.dialog.close()
      handleRunResult(action, result)
    } catch (error) {
      app.dialogRunPending = false
      if (session !== app.dialogSession || !dom.dialog.open) {
        showBanner(
          `Could not run ${hasText(action.label) ? action.label : action.id}`,
          error,
          'action'
        )
        return
      }
      renderModalError(action, error, 'Action failed')
    }
  }

  function handleRunResult(action, result) {
    if (!isRecord(result)) throw new ApiError('The dev server returned an invalid action response.')
    if (result.kind === 'job' && isRecord(result.job)) {
      adoptStartedJob(result.job)
      announce(`Started ${hasText(action.label) ? action.label : action.id}.`)
      return
    }
    if (result.kind === 'service') {
      if (isRecord(result.registry) && app.state) {
        app.state = { ...app.state, registry: result.registry }
      }
      renderServices()
      syncActionAvailability()
      refreshState()
      announce(`${hasText(action.label) ? action.label : action.id} finished.`)
      return
    }
    throw new ApiError('The dev server returned an unexpected action response.')
  }

  function onDialogClose() {
    app.dialogSession += 1
    app.dialogRunPending = false
    const trigger = app.dialogTrigger
    if (trigger) {
      clearPending(trigger)
      syncActionAvailability()
    }
    app.dialogAction = null
    app.dialogParams = null
    app.dialogPreview = null
    app.dialogTrigger = null
    dom.dialog.replaceChildren()
    if (!trigger) return
    if (trigger.hasAttribute('data-run-action')) renderServices()
    syncActionAvailability()
    let target = trigger.isConnected ? trigger : null
    if (!target && trigger.dataset.focusKey) {
      target = document.querySelector(`[data-focus-key="${CSS.escape(trigger.dataset.focusKey)}"]`)
    }
    if (target && !target.disabled && !target.hidden) target.focus({ preventScroll: true })
    else if (!dom.activityToggle.hidden && !dom.activityToggle.disabled)
      dom.activityToggle.focus({ preventScroll: true })
    else dom.activity.focus({ preventScroll: true })
  }

  function handleRunActionClick(button) {
    const actionId = button.dataset.runAction
    const action = catalogActionById(actionId)
    if (!action) {
      showBanner(
        'Action unavailable',
        new ApiError(`Action ${actionId} is not in the current catalog.`),
        'action'
      )
      return
    }
    const params = {}
    if (hasText(button.dataset.service)) params.service = button.dataset.service
    const reason = runActionBlocker(actionId, params)
    if (reason) {
      renderServices()
      syncActionAvailability()
      announce(`${hasText(action.label) ? action.label : actionId} unavailable: ${reason}`)
      return
    }
    requestAction(action, params, button)
  }

  function onActionSubmit(event) {
    const form = event.target instanceof Element ? event.target.closest('form.action-item') : null
    if (!form) return
    event.preventDefault()
    const action = catalogActionById(form.dataset.actionId)
    if (!action) {
      showBanner(
        'Action unavailable',
        new ApiError('That action is not in the current catalog.'),
        'action'
      )
      return
    }
    const reason = baseActionBlocker(action)
    if (reason) {
      syncActionAvailability()
      announce(`${hasText(action.label) ? action.label : action.id} unavailable: ${reason}`)
      return
    }
    const params = normalizeFormParams(form, action)
    const row = form.closest('tr.action-row')
    const fallbackSubmit = row
      ? row.querySelector('button[type="submit"]')
      : form.querySelector('button[type="submit"]')
    const submitter =
      event.submitter instanceof HTMLButtonElement ? event.submitter : fallbackSubmit
    requestAction(action, params, submitter)
  }

  function onDialogCancel(event) {
    if (app.dialogRunPending) event.preventDefault()
  }

  function onDialogChange(event) {
    const target = event.target instanceof Element ? event.target : null
    if (target && target.closest('#modal-production-check')) updateModalConfirmGuard()
  }

  return {
    baseActionBlocker,
    isRoutineControlReason,
    serviceStateBlocker,
    serviceActionReasons,
    registryDisplay,
    registryControlReasons,
    runActionBlocker,
    applyAvailability,
    setPending,
    clearPending,
    syncActionAvailability,
    normalizeFormParams,
    rebuildModalHeader,
    focusModalStart,
    renderModalLoading,
    renderModalError,
    renderModalPreview,
    updateModalConfirmGuard,
    openConfirmDialog,
    runWithoutConfirmation,
    requestAction,
    confirmDialogRun,
    handleRunResult,
    onDialogClose,
    handleRunActionClick,
    onActionSubmit,
    onDialogCancel,
    onDialogChange,
  }
}
