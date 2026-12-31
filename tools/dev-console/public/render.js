// Section renderers for Clara Dev. Every dynamic value is inserted with DOM APIs.

import {
  artifactTone,
  coreVersionIds,
  dirtyFileLimit,
  effectInfo,
  effectOrder,
  formatBytes,
  formatClock,
  formatDateTime,
  formatValue,
  groupStorageLocations,
  h,
  hasText,
  humanize,
  isRecord,
  linkNode,
  list,
  normalizeEffect,
  noticeBox,
  plural,
  registryButtonDefs,
  releaseRegistryTone,
  replace,
  runningStates,
  safeId,
  serviceActionIds,
  serviceTone,
  shortCommit,
  stateText,
  statusBadge,
  str,
  skeleton,
  urlTextNode,
} from './ui.js'

export function createRenderer(ctx) {
  const { app, dom } = ctx
  const syncActionAvailability = (...args) => ctx.syncActionAvailability(...args)
  const serviceActionReasons = (...args) => ctx.serviceActionReasons(...args)
  const registryDisplay = (...args) => ctx.registryDisplay(...args)
  const registryControlReasons = (...args) => ctx.registryControlReasons(...args)
  const isRoutineControlReason = (...args) => ctx.isRoutineControlReason(...args)

  function catalogActions() {
    return list(app.catalog?.actions).filter(isRecord)
  }

  function catalogActionById(id) {
    return catalogActions().find((action) => action.id === id) || null
  }

  function renderHeader() {
    const state = app.state
    const bootstrapCheckout = isRecord(app.bootstrap?.checkout) ? app.bootstrap.checkout : {}
    const checkout = isRecord(state?.checkout) ? state.checkout : {}
    const name = hasText(checkout.name)
      ? checkout.name
      : hasText(bootstrapCheckout.name)
        ? bootstrapCheckout.name
        : 'Clara checkout'
    const nodes = [h('span', { class: 'header-checkout' }, h('strong', null, name))]
    if (!state) {
      nodes.push(
        app.stateUnavailable
          ? statusBadge('State unavailable', 'warning')
          : stateText('Loading', 'neutral')
      )
      nodes.push(
        h(
          'span',
          { class: 'header-updated' },
          app.stateUnavailable ? 'Not connected' : 'Loading state…'
        )
      )
      replace(dom.headerContext, nodes)
      dom.generatedAt.textContent = app.stateUnavailable
        ? 'State unavailable'
        : 'Waiting for state…'
      return
    }
    const commit = hasText(checkout.commit) ? shortCommit(checkout.commit) : '—'
    const branch = hasText(checkout.branch) ? checkout.branch : '—'
    const files = list(checkout.files)
    const checkoutError = hasText(checkout.error) || !isRecord(state.checkout)
    nodes.push(
      h(
        'span',
        { class: 'header-fact' },
        h('span', { class: 'header-label' }, 'commit'),
        h('code', { title: str(checkout.commit) }, commit)
      ),
      h(
        'span',
        { class: 'header-fact' },
        h('span', { class: 'header-label' }, 'branch'),
        h('code', { title: branch }, branch)
      )
    )
    if (checkoutError && checkout.dirty !== true) {
      nodes.push(statusBadge('Unavailable', 'warning'))
    } else if (checkout.dirty === true) {
      nodes.push(statusBadge(`Dirty · ${plural(files.length, 'file')}`, 'warning'))
    } else if (checkout.dirty === false) {
      nodes.push(stateText('Clean', 'success'))
    } else {
      nodes.push(stateText('Working tree unknown', 'neutral'))
    }
    const generated = state.generatedAt
    nodes.push(
      h(
        'span',
        { class: 'header-updated', title: str(generated) },
        hasText(generated) ? `Updated ${formatClock(generated)}` : 'Update time unknown'
      )
    )
    replace(dom.headerContext, nodes)
    dom.generatedAt.textContent = hasText(generated)
      ? `Generated ${formatDateTime(generated)}`
      : 'Generation time not reported'
  }

  function addFact(listNode, label, ...valueNodes) {
    listNode.append(
      h(
        'div',
        { class: 'fact' },
        h('dt', { class: 'fact-label' }, label),
        h('dd', { class: 'fact-value' }, ...valueNodes)
      )
    )
  }

  function renderOverview() {
    const state = app.state
    if (!state) {
      replace(
        dom.overview,
        noticeBox('warning', 'Unavailable:', 'Checkout and Clara status could not be loaded.')
      )
      return
    }
    const checkout = isRecord(state.checkout) ? state.checkout : null
    const clara = isRecord(state.clara) ? state.clara : null
    const checkoutCol = h('article', {
      class: 'overview-col',
      'aria-labelledby': 'overview-checkout-heading',
    })
    checkoutCol.append(h('h3', { id: 'overview-checkout-heading' }, 'Checkout'))
    if (!checkout) {
      checkoutCol.append(noticeBox('warning', 'Unavailable:', 'Checkout state was not reported.'))
    } else {
      if (hasText(checkout.error))
        checkoutCol.append(noticeBox('warning', 'Unavailable:', checkout.error))
      const facts = h('dl', { class: 'fact-list' })
      const root = hasText(checkout.root) ? checkout.root : str(app.bootstrap?.checkout?.root)
      addFact(
        facts,
        'Root',
        root ? h('code', { class: 'path' }, root) : h('span', { class: 'muted' }, '—')
      )
      addFact(
        facts,
        'Branch',
        hasText(checkout.branch)
          ? h('code', null, checkout.branch)
          : h('span', { class: 'muted' }, '—')
      )
      const fullCommit = str(checkout.commit)
      addFact(
        facts,
        'Commit',
        fullCommit
          ? h('code', { title: fullCommit }, shortCommit(fullCommit))
          : h('span', { class: 'muted' }, '—')
      )
      addFact(
        facts,
        'Subject',
        hasText(checkout.subject) ? checkout.subject : h('span', { class: 'muted' }, '—')
      )
      const upstream = isRecord(checkout.upstream) ? checkout.upstream : null
      if (upstream) {
        const ahead = Number.isFinite(Number(upstream.ahead)) ? Number(upstream.ahead) : 0
        const behind = Number.isFinite(Number(upstream.behind)) ? Number(upstream.behind) : 0
        addFact(
          facts,
          'Upstream',
          h(
            'span',
            { class: 'upstream' },
            h('code', null, hasText(upstream.name) ? upstream.name : 'upstream'),
            h('span', { class: 'upstream-counts' }, `${ahead} ahead, ${behind} behind`)
          )
        )
      } else {
        addFact(
          facts,
          'Upstream',
          h(
            'span',
            { class: 'muted' },
            checkout.upstream === null ? 'No upstream configured' : 'Not reported'
          )
        )
      }
      const files = list(checkout.files)
        .filter(isRecord)
        .map((file) => ({
          status: hasText(file.status) ? file.status : '?',
          path: hasText(file.path) ? file.path : 'unknown path',
        }))
      const treeParts = []
      if (checkout.dirty === true) {
        treeParts.push(statusBadge(`Dirty · ${plural(files.length, 'file')}`, 'warning'))
      } else if (hasText(checkout.error)) {
        treeParts.push(statusBadge('Unavailable', 'warning'))
      } else if (checkout.dirty === false) {
        treeParts.push(stateText('Clean', 'success'))
      } else {
        treeParts.push(stateText('Unknown', 'neutral'))
      }
      if (checkout.dirty === true) {
        if (files.length === 0) {
          treeParts.push(h('p', { class: 'cell-sub' }, 'No changed files reported.'))
        } else {
          const visible = app.dirtyExpanded ? files : files.slice(0, dirtyFileLimit)
          const fileList = h(
            'ul',
            { class: 'dirty-files', 'aria-label': 'Dirty files' },
            visible.map((file) =>
              h(
                'li',
                null,
                h('span', { class: 'file-status' }, file.status),
                h('code', null, file.path)
              )
            )
          )
          treeParts.push(fileList)
          if (files.length > dirtyFileLimit) {
            const hiddenCount = files.length - dirtyFileLimit
            treeParts.push(
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-small btn-quiet',
                  'data-toggle-files': 'true',
                  'data-focus-key': 'toggle-files',
                  'aria-expanded': app.dirtyExpanded ? 'true' : 'false',
                },
                app.dirtyExpanded
                  ? 'Show fewer files'
                  : `Show ${hiddenCount} more ${hiddenCount === 1 ? 'file' : 'files'}`
              )
            )
          }
        }
      }
      addFact(facts, 'Working tree', ...treeParts)
      checkoutCol.append(facts)
    }

    const claraCol = h('article', {
      class: 'overview-col',
      'aria-labelledby': 'overview-clara-heading',
    })
    claraCol.append(h('h3', { id: 'overview-clara-heading' }, 'Clara'))
    if (!clara) {
      claraCol.append(noticeBox('warning', 'Unavailable:', 'Clara status was not reported.'))
    } else {
      if (hasText(clara.error)) claraCol.append(noticeBox('warning', 'Unavailable:', clara.error))
      const facts = h('dl', { class: 'fact-list' })
      let installedNode
      if (clara.installed === true) installedNode = stateText('Installed', 'success')
      else if (clara.installed === false) installedNode = stateText('Not installed', 'neutral')
      else installedNode = stateText('Unknown', 'neutral')
      addFact(facts, 'CLI', installedNode)
      addFact(
        facts,
        'Installed CLI version',
        hasText(clara.version)
          ? h('span', { class: 'mono version-text' }, clara.version)
          : h(
              'span',
              { class: 'muted' },
              clara.installed === false ? 'Not installed' : 'Not reported'
            )
      )
      if (hasText(clara.binary))
        addFact(facts, 'Binary', h('code', { class: 'path' }, clara.binary))
      if (Array.isArray(clara.services) || clara.installed === true) {
        const services = list(clara.services).filter(isRecord)
        const running = services.filter((service) =>
          runningStates.has(str(service.state).toLowerCase())
        ).length
        addFact(
          facts,
          'Services',
          services.length
            ? h('span', null, `${running} of ${services.length} running`)
            : h('span', { class: 'muted' }, 'None reported')
        )
      }
      if (hasText(clara.generatedAt)) {
        addFact(facts, 'CLI status at', formatDateTime(clara.generatedAt))
      }
      claraCol.append(facts)
    }
    replace(dom.overview, checkoutCol, claraCol)
  }

  function summarizeReasons(entries) {
    const disabled = entries.filter((entry) => entry.reason)
    if (!disabled.length) return ''
    const unique = [...new Set(disabled.map((entry) => entry.reason))]
    if (unique.length === 1) {
      const labels = disabled.map((entry) => entry.label)
      return labels.length > 1
        ? `${labels.join(', ')} unavailable: ${unique[0]}`
        : `${labels[0]} unavailable: ${unique[0]}`
    }
    return disabled.map((entry) => `${entry.label}: ${entry.reason}`).join(' · ')
  }

  function desiredText(value) {
    if (value === true) return 'Enabled'
    if (value === false) return 'Disabled'
    return hasText(value) ? humanize(value) : 'Unknown'
  }

  function reachableBadge(value) {
    if (value === true) return stateText('Reachable', 'success')
    if (value === false) return statusBadge('Unreachable', 'danger')
    return stateText('Unknown', 'neutral')
  }

  function buildServiceVersionCell(service) {
    const actual = hasText(service.actualVersion)
      ? service.actualVersion
      : hasText(service.version)
        ? service.version
        : ''
    const expected = hasText(service.expectedVersion) ? service.expectedVersion : ''
    const rawDrift = service.drift
    const driftValue =
      rawDrift === true ||
      (typeof rawDrift === 'string' &&
        rawDrift.trim() !== '' &&
        !['none', 'false', '0', 'no'].includes(rawDrift.trim().toLowerCase()))
    const mismatch = Boolean(actual && expected && actual !== expected)
    const cell = h('div', { class: 'version-cell' })
    cell.append(h('span', { class: actual ? 'mono' : 'muted' }, actual || 'Unknown'))
    if (driftValue || mismatch) {
      cell.append(statusBadge('Drift', 'warning'))
      let detail = ''
      if (expected) detail = `Expected ${expected}`
      else if (
        typeof rawDrift === 'string' &&
        rawDrift.trim() &&
        !['true', '1', 'yes'].includes(rawDrift.trim().toLowerCase())
      ) {
        detail = humanize(rawDrift)
      }
      if (detail) cell.append(h('span', { class: 'cell-sub drift-detail' }, detail))
    }
    return cell
  }

  function buildServiceTable(services) {
    const table = h('table', { class: 'data-table service-table' })
    table.append(
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          ['Service', 'State', 'Desired', 'Reachable', 'URL', 'Port', 'Version', 'Actions'].map(
            (label) => h('th', { scope: 'col' }, label)
          )
        )
      )
    )
    const body = h('tbody')
    for (const service of services) {
      const name = hasText(service.name) ? service.name : 'unknown'
      const state = str(service.state)
      const reasons = serviceActionReasons(service)
      const helpId = `service-help-${safeId(name)}`
      const routineHelpId = `${helpId}-routine`
      const visibleHelpId = `${helpId}-visible`
      const defs = [
        { key: 'start', label: 'Start' },
        { key: 'restart', label: 'Restart' },
        { key: 'stop', label: 'Stop' },
      ].map((def) => ({ ...def, id: serviceActionIds[def.key], reason: reasons[def.key] || '' }))
      const routineHelp = summarizeReasons(
        defs.filter((def) => def.reason && isRoutineControlReason(def.reason))
      )
      const visibleHelp = summarizeReasons(
        defs.filter((def) => def.reason && !isRoutineControlReason(def.reason))
      )
      const buttons = defs.map((def) => {
        const describedBy = def.reason
          ? isRoutineControlReason(def.reason)
            ? routineHelpId
            : visibleHelpId
          : null
        return h(
          'button',
          {
            type: 'button',
            class: `btn btn-small${def.key === 'stop' ? '' : ' btn-local'}`,
            dataset: {
              runAction: def.id,
              service: name,
              focusKey: `service-${def.key}-${name}`,
            },
            disabled: Boolean(def.reason),
            title: def.reason || null,
            'aria-describedby': describedBy,
          },
          def.label
        )
      })
      const actionCell = h(
        'td',
        { class: 'cell-actions', 'data-label': 'Actions' },
        h(
          'div',
          { class: 'button-row', role: 'group', 'aria-label': `Actions for ${name}` },
          buttons
        ),
        visibleHelp ? h('p', { class: 'control-reason', id: visibleHelpId }, visibleHelp) : null,
        routineHelp ? h('p', { class: 'sr-only', id: routineHelpId }, routineHelp) : null
      )
      const meta = []
      if (typeof service.pid === 'number' || hasText(service.pid)) meta.push(`PID ${service.pid}`)
      const port =
        typeof service.port === 'number' || hasText(service.port)
          ? h('code', null, str(service.port))
          : '—'
      body.append(
        h(
          'tr',
          null,
          h(
            'td',
            { class: 'cell-service', 'data-label': 'Service' },
            h('strong', { class: 'service-name' }, name),
            meta.length ? h('span', { class: 'cell-sub' }, meta.join(' · ')) : null
          ),
          h(
            'td',
            { 'data-label': 'State' },
            serviceTone(state) === 'danger'
              ? statusBadge(hasText(state) ? humanize(state) : 'Unknown', 'danger')
              : stateText(hasText(state) ? humanize(state) : 'Unknown', serviceTone(state))
          ),
          h('td', { 'data-label': 'Desired' }, desiredText(service.desired)),
          h('td', { 'data-label': 'Reachable' }, reachableBadge(service.reachable)),
          h('td', { 'data-label': 'URL' }, linkNode(service.url, '—')),
          h('td', { 'data-label': 'Port' }, port),
          h('td', { 'data-label': 'Version' }, buildServiceVersionCell(service)),
          actionCell
        )
      )
    }
    table.append(body)
    return h(
      'div',
      { class: 'table-wrap', role: 'region', 'aria-label': 'Clara services', tabindex: '0' },
      table
    )
  }

  function renderServices() {
    if (!app.state) {
      replace(
        dom.services,
        noticeBox('warning', 'Unavailable:', 'Service state could not be loaded.')
      )
      return
    }
    const hasClara = isRecord(app.state.clara)
    const clara = hasClara ? app.state.clara : {}
    const services = list(clara.services).filter(isRecord)
    const serviceBlock = h('div', { class: 'subsection' })
    serviceBlock.append(h('div', { class: 'subsection-head' }, h('h3', null, 'Clara services')))
    if (!hasClara) {
      serviceBlock.append(noticeBox('warning', 'Unavailable:', 'Clara status was not reported.'))
    } else if (hasText(clara.error)) {
      serviceBlock.append(noticeBox('warning', 'Unavailable:', clara.error))
    }
    if (!services.length) {
      serviceBlock.append(
        h(
          'p',
          { class: 'empty' },
          clara.installed === false
            ? 'Clara is not installed, so no services are available.'
            : 'No Clara services reported.'
        )
      )
    } else {
      serviceBlock.append(buildServiceTable(services))
    }
    replace(dom.services, serviceBlock, buildRegistryBlock(app.state.registry))
  }

  function buildRegistryBlock(rawRegistry) {
    const registry = isRecord(rawRegistry) ? rawRegistry : null
    const display = registryDisplay(registry)
    const block = h('div', { class: 'subsection registry-block' })
    block.append(
      h(
        'div',
        { class: 'subsection-head' },
        h('h3', null, 'Dev registry'),
        display.key === 'failed'
          ? statusBadge(display.label, display.tone)
          : stateText(display.label, display.tone)
      ),
      h('p', { class: 'subsection-note' }, 'Only a server started here can be stopped here.')
    )
    if (!registry) {
      block.append(noticeBox('warning', 'Unavailable:', 'Registry state was not reported.'))
    } else if (hasText(registry.configError)) {
      block.append(noticeBox('warning', 'Configuration error:', registry.configError))
    }
    const facts = h('dl', { class: 'registry-facts' })
    const addRegistryFact = (label, ...valueNodes) => {
      facts.append(
        h(
          'div',
          { class: 'registry-fact' },
          h('dt', { class: 'fact-label' }, label),
          h('dd', { class: 'fact-value' }, ...valueNodes)
        )
      )
    }
    addRegistryFact('URL', linkNode(registry?.url, 'Not configured'))
    addRegistryFact(
      'Managed',
      h('span', null, registry?.managed === true ? 'Console-managed' : 'Not console-managed')
    )
    addRegistryFact(
      'PID',
      typeof registry?.pid === 'number' || hasText(registry?.pid)
        ? h('code', null, str(registry.pid))
        : h('span', { class: 'muted' }, '—')
    )
    const storeNode = []
    if (registry?.storeExists === true) {
      storeNode.push(
        hasText(registry.storeUpdatedAt)
          ? `Built ${formatDateTime(registry.storeUpdatedAt)}`
          : 'Built · time unknown'
      )
    } else {
      storeNode.push('No store built')
    }
    if (hasText(registry?.storeDir))
      storeNode.push(h('span', { class: 'cell-sub mono' }, registry.storeDir))
    addRegistryFact('Store', ...(storeNode[0] ? [storeNode[0]] : []), ...storeNode.slice(1))
    let exitNode
    if (isRecord(registry?.lastExit)) {
      const exit = registry.lastExit
      const parts = []
      if (exit.code !== null && exit.code !== undefined) parts.push(`Exit code ${exit.code}`)
      if (hasText(exit.signal)) parts.push(`signal ${exit.signal}`)
      if (hasText(exit.at)) parts.push(formatDateTime(exit.at))
      exitNode = parts.length ? parts.join(' · ') : 'Exit recorded'
    } else {
      exitNode = h('span', { class: 'muted' }, 'No exit recorded')
    }
    addRegistryFact('Last exit', exitNode)
    addRegistryFact(
      'Config',
      hasText(registry?.configPath)
        ? h('code', { class: 'path' }, registry.configPath)
        : h('span', { class: 'muted' }, 'Not reported')
    )
    block.append(facts)

    const reasons = registryControlReasons(registry)
    const defs = registryButtonDefs.map((def) => ({ ...def, reason: reasons[def.key] || '' }))
    const helpId = 'registry-action-help'
    const routineHelpId = `${helpId}-routine`
    const visibleHelpId = `${helpId}-visible`
    const routineHelp = summarizeReasons(
      defs.filter((def) => def.reason && isRoutineControlReason(def.reason))
    )
    const visibleHelp = summarizeReasons(
      defs.filter((def) => def.reason && !isRoutineControlReason(def.reason))
    )
    const buttons = defs.map((def) => {
      const describedBy = def.reason
        ? isRoutineControlReason(def.reason)
          ? routineHelpId
          : visibleHelpId
        : null
      return h(
        'button',
        {
          type: 'button',
          class: `btn btn-small${def.key === 'stop' ? '' : ' btn-local'}`,
          dataset: { runAction: def.id, focusKey: `registry-${def.key}` },
          disabled: Boolean(def.reason),
          title: def.reason || null,
          'aria-describedby': describedBy,
        },
        def.label
      )
    })
    block.append(
      h(
        'div',
        { class: 'registry-actions' },
        h(
          'div',
          { class: 'button-row', role: 'group', 'aria-label': 'Dev registry actions' },
          buttons
        ),
        visibleHelp ? h('p', { class: 'control-reason', id: visibleHelpId }, visibleHelp) : null,
        routineHelp ? h('p', { class: 'sr-only', id: routineHelpId }, routineHelp) : null
      )
    )

    const logLines = list(registry?.logs).map((line) =>
      typeof line === 'string' ? line : formatValue(line)
    )
    const logs = h(
      'details',
      { class: 'logs', open: app.registryLogsOpen },
      h('summary', null, `Recent logs (${logLines.length})`),
      h(
        'pre',
        { class: 'output', tabindex: '0', 'aria-label': 'Recent dev registry logs' },
        logLines.length ? urlTextNode(logLines.join('\n')) : 'No log output yet.'
      )
    )
    logs.addEventListener('toggle', () => {
      app.registryLogsOpen = logs.open
    })
    block.append(logs)
    return block
  }

  function isAdapterEntry(entry) {
    if (!isRecord(entry)) return false
    const id = str(entry.id).toLowerCase()
    const label = str(entry.label).toLowerCase()
    return !coreVersionIds.includes(id) && (id.includes('adapter') || label.includes('adapter'))
  }

  function installedVersionCell(local, installed) {
    if (!installed) {
      return h('span', { class: 'muted' }, 'Unknown')
    }
    const stack = h('div', { class: 'cell-stack' })
    const path = hasText(installed.path)
      ? h('span', { class: 'cell-sub mono' }, installed.path)
      : null
    if (installed.installed === true) {
      const version = hasText(installed.version) ? installed.version : 'version unknown'
      const differs =
        hasText(installed.version) &&
        isRecord(local) &&
        hasText(local.version) &&
        !['unavailable', 'unknown'].includes(local.version) &&
        local.version !== installed.version
      stack.append(
        h(
          'span',
          { class: 'version-line' },
          h('span', { class: 'mono' }, version),
          differs ? statusBadge('Differs', 'warning') : null
        )
      )
    } else if (installed.installed === false) {
      stack.append(stateText('Not installed', 'neutral'))
    } else {
      stack.append(h('span', { class: 'muted' }, 'Unknown'))
    }
    if (hasText(installed.error)) {
      stack.append(h('span', { class: 'cell-sub' }, `Unavailable: ${installed.error}`))
    }
    if (path) stack.append(path)
    return stack
  }

  function buildVersionTable(columns, rows, ariaLabel) {
    if (!rows.length) return null
    const table = h('table', { class: 'data-table version-table' })
    table.append(
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          columns.map((column) => h('th', { scope: 'col' }, column))
        )
      )
    )
    const body = h('tbody')
    for (const row of rows) {
      body.append(h('tr', null, ...row.map((cell) => h('td', null, cell))))
    }
    table.append(body)
    return h(
      'div',
      { class: 'table-wrap', role: 'region', 'aria-label': ariaLabel, tabindex: '0' },
      table
    )
  }

  function renderVersions() {
    if (!app.state) {
      replace(
        dom.versions,
        noticeBox('warning', 'Unavailable:', 'Version state could not be loaded.')
      )
      return
    }
    const versions = isRecord(app.state.versions) ? app.state.versions : null
    if (!versions) {
      replace(dom.versions, noticeBox('warning', 'Unavailable:', 'Version state was not reported.'))
      return
    }
    const locals = list(versions.local).filter(isRecord)
    const installed = list(versions.installed).filter(isRecord)
    const localById = new Map()
    const installedById = new Map()
    for (const item of locals)
      if (hasText(item.id) && !localById.has(item.id)) localById.set(item.id, item)
    for (const item of installed)
      if (hasText(item.id) && !installedById.has(item.id)) installedById.set(item.id, item)

    const toolRows = []
    const seenTools = new Set()
    const addTool = (id) => {
      if (seenTools.has(id)) return
      const local = localById.get(id) || null
      const inst = installedById.get(id) || null
      if (!local && !inst) return
      seenTools.add(id)
      const name = hasText(local?.label) ? local.label : hasText(inst?.label) ? inst.label : id
      const localNode = local
        ? h(
            'span',
            { class: local.version === 'unavailable' ? 'muted' : 'mono' },
            hasText(local.version) ? local.version : '—'
          )
        : h('span', { class: 'muted' }, '—')
      toolRows.push([
        h('span', { class: 'version-name' }, name),
        localNode,
        installedVersionCell(local, inst),
      ])
    }
    for (const id of coreVersionIds) addTool(id)
    for (const [id, item] of localById) if (!isAdapterEntry(item)) addTool(id)
    for (const [id, item] of installedById) if (!isAdapterEntry(item)) addTool(id)

    const adapterRows = []
    const seenAdapters = new Set()
    const addAdapter = (id, local, inst) => {
      if (seenAdapters.has(id)) return
      seenAdapters.add(id)
      const name = hasText(local?.label) ? local.label : hasText(inst?.label) ? inst.label : id
      const localNode = local
        ? h(
            'span',
            { class: local.version === 'unavailable' ? 'muted' : 'mono' },
            hasText(local.version) ? local.version : '—'
          )
        : h('span', { class: 'muted' }, '—')
      adapterRows.push([
        h('span', { class: 'version-name' }, name),
        localNode,
        installedVersionCell(local, inst),
      ])
    }
    for (const [id, item] of localById)
      if (isAdapterEntry(item)) addAdapter(id, item, installedById.get(id) || null)
    for (const [id, item] of installedById) {
      if (isAdapterEntry(item) && !seenAdapters.has(id)) addAdapter(id, null, item)
    }

    const toolsTable = buildVersionTable(
      ['Tool', 'Checkout', 'Installed'],
      toolRows,
      'Tool version comparison'
    )
    const adapterTable = buildVersionTable(
      ['Adapter', 'Checkout', 'Installed'],
      adapterRows,
      'Adapter version comparison'
    )
    const nodes = [
      h(
        'div',
        { class: 'subsection' },
        h('h3', null, 'Installed tools'),
        toolsTable || h('p', { class: 'empty' }, 'No tool versions reported.')
      ),
      h(
        'div',
        { class: 'subsection' },
        h('h3', null, 'Adapter versions'),
        adapterTable || h('p', { class: 'empty' }, 'No adapter versions reported.')
      ),
    ]
    replace(dom.versions, nodes)
  }

  function storageLocationLabel(location) {
    if (hasText(location.label)) return location.label
    if (hasText(location.branch)) return location.branch
    if (hasText(location.path)) return location.path
    return str(location.kind) || 'Folder'
  }

  function storageShareText(share) {
    if (!(share > 0)) return '0%'
    return share < 0.001 ? '<0.1%' : `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`
  }

  function buildStorageTable(locations, totalBytes, label) {
    const groupBytes = locations.reduce(
      (sum, location) =>
        sum + (Number.isFinite(Number(location.bytes)) ? Number(location.bytes) : 0),
      0
    )
    const groupFiles = locations.reduce(
      (sum, location) =>
        sum + (Number.isFinite(Number(location.files)) ? Number(location.files) : 0),
      0
    )
    const table = h('table', { class: 'data-table storage-table' })
    table.append(
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          ['Location', 'Size', 'Share', 'Files'].map((label) => h('th', { scope: 'col' }, label))
        )
      )
    )
    const body = h('tbody')
    for (const location of locations) {
      const missing = location.exists === false
      const bytes = Number.isFinite(Number(location.bytes)) ? Number(location.bytes) : 0
      const files = Number.isFinite(Number(location.files)) ? Number(location.files) : 0
      const share = totalBytes > 0 ? bytes / totalBytes : 0
      const shareText = storageShareText(share)
      const meta = []
      if (hasText(location.path)) {
        meta.push(h('span', { class: 'cell-sub mono' }, location.path))
      }
      if (location.kind === 'worktree' && location.detached === true) {
        meta.push(h('span', { class: 'cell-sub' }, 'Detached HEAD'))
      }
      if (missing) meta.push(h('span', { class: 'cell-sub' }, 'Folder does not exist'))
      if (hasText(location.error)) {
        meta.push(h('span', { class: 'cell-sub storage-error' }, location.error))
      }
      body.append(
        h(
          'tr',
          null,
          h(
            'td',
            { class: 'cell-storage', 'data-label': 'Location' },
            h('strong', { class: 'storage-name' }, storageLocationLabel(location)),
            ...meta
          ),
          h(
            'td',
            { 'data-label': 'Size' },
            h('span', { class: `storage-size mono${missing ? ' muted' : ''}` }, formatBytes(bytes))
          ),
          h(
            'td',
            { 'data-label': 'Share' },
            h(
              'div',
              { class: 'storage-share' },
              h('progress', {
                class: 'storage-meter',
                max: Math.max(totalBytes, 1),
                value: bytes,
                'aria-label': `${storageLocationLabel(location)} share of watched storage`,
              }),
              h('span', null, shareText)
            )
          ),
          h('td', { 'data-label': 'Files' }, files.toLocaleString())
        )
      )
    }
    table.append(body)
    table.append(
      h(
        'tfoot',
        null,
        h(
          'tr',
          null,
          h('td', null, h('strong', null, `Total (${plural(locations.length, 'folder')})`)),
          h('td', null, h('strong', { class: 'mono' }, formatBytes(groupBytes))),
          h(
            'td',
            null,
            h(
              'strong',
              { class: 'storage-share-total' },
              storageShareText(totalBytes > 0 ? groupBytes / totalBytes : 0)
            )
          ),
          h('td', null, groupFiles.toLocaleString())
        )
      )
    )
    return h(
      'div',
      { class: 'table-wrap', role: 'region', 'aria-label': label, tabindex: '0' },
      table
    )
  }

  function updateStorageButton() {
    if (!dom.storageRefresh) return
    const loading = app.storagePending || app.state?.storage?.state === 'loading'
    dom.storageRefresh.disabled = !app.token || loading
    dom.storageRefresh.textContent = loading ? 'Measuring…' : 'Refresh sizes'
    dom.storageRefresh.setAttribute('aria-busy', loading ? 'true' : 'false')
  }

  function renderStorage() {
    if (!dom.storage) return
    if (!app.state) {
      if (dom.storageMeta) dom.storageMeta.textContent = 'Waiting for state…'
      replace(
        dom.storage,
        noticeBox('warning', 'Unavailable:', 'Storage sizes could not be loaded.')
      )
      updateStorageButton()
      return
    }
    const storage = isRecord(app.state.storage) ? app.state.storage : null
    if (!storage) {
      if (dom.storageMeta) dom.storageMeta.textContent = 'Not reported'
      replace(dom.storage, noticeBox('warning', 'Unavailable:', 'Storage state was not reported.'))
      updateStorageButton()
      return
    }
    const locations = list(storage.locations).filter(isRecord)
    const totalBytes = Number.isFinite(Number(storage.totalBytes))
      ? Number(storage.totalBytes)
      : locations.reduce(
          (sum, location) =>
            sum + (Number.isFinite(Number(location.bytes)) ? Number(location.bytes) : 0),
          0
        )
    const totalFiles = Number.isFinite(Number(storage.totalFiles))
      ? Number(storage.totalFiles)
      : locations.reduce(
          (sum, location) =>
            sum + (Number.isFinite(Number(location.files)) ? Number(location.files) : 0),
          0
        )
    const metaParts = []
    if (storage.state === 'loading') metaParts.push('Refreshing sizes…')
    if (hasText(storage.checkedAt)) {
      metaParts.push(`Sizes checked ${formatDateTime(storage.checkedAt)}`)
    } else if (storage.state === 'idle') {
      metaParts.push('Waiting for sizes…')
    }
    if (dom.storageMeta) dom.storageMeta.textContent = metaParts.join(' · ') || 'Folder sizes'
    updateStorageButton()

    if (storage.state === 'idle' || (storage.state === 'loading' && locations.length === 0)) {
      replace(dom.storage, skeleton('storage', 'Measuring folder sizes…'))
      return
    }
    const nodes = []
    if (hasText(storage.warning)) {
      nodes.push(noticeBox('warning', 'Worktree discovery:', storage.warning))
    }
    if (hasText(storage.error)) {
      nodes.push(noticeBox('warning', 'Sizes unavailable:', storage.error))
    }
    if (locations.length === 0) {
      nodes.push(h('p', { class: 'empty' }, 'No storage folders were reported.'))
    } else {
      nodes.push(
        h(
          'p',
          { class: 'storage-summary' },
          h('strong', null, formatBytes(totalBytes)),
          ` across ${plural(locations.length, 'folder')} · ${totalFiles.toLocaleString()} files`
        ),
        h(
          'p',
          { class: 'subsection-note' },
          'Folder sizes include files below each path and do not follow symlinks. Sizes refresh automatically and on demand.'
        )
      )
      const groups = groupStorageLocations(locations)
      const sections = [
        { key: 'clara', title: 'Clara files' },
        { key: 'repository', title: 'Repository' },
        { key: 'worktrees', title: 'Worktrees' },
        { key: 'other', title: 'Other folders' },
      ]
      for (const section of sections) {
        const groupLocations = groups[section.key]
        if (!groupLocations.length) continue
        nodes.push(
          h(
            'div',
            { class: 'subsection storage-group' },
            h(
              'div',
              { class: 'subsection-head' },
              h('h3', null, section.title),
              h('span', { class: 'section-meta' }, plural(groupLocations.length, 'folder'))
            ),
            buildStorageTable(groupLocations, totalBytes, `${section.title} folder sizes`)
          )
        )
      }
    }
    replace(dom.storage, nodes)
  }

  function summaryLabel(key) {
    const labels = {
      upToDate: 'Up to date',
      releaseRequired: 'Release required',
      notReleased: 'Not released',
      checkoutBehind: 'Checkout behind',
      unknown: 'Unknown',
    }
    return labels[key] || humanize(key)
  }

  function summaryTone(key, value) {
    if (!value) return 'neutral'
    if (key === 'upToDate') return 'success'
    return 'warning'
  }

  function renderReleases() {
    const state = app.state
    if (!state) {
      replace(
        dom.releases,
        noticeBox('warning', 'Unavailable:', 'Release status could not be loaded.')
      )
      updateReleaseButton()
      return
    }
    const releases = isRecord(state.releases) ? state.releases : null
    updateReleaseButton()
    if (!releases) {
      replace(
        dom.releases,
        noticeBox('warning', 'Unavailable:', 'Release status was not reported.')
      )
      return
    }
    const releaseState = str(releases.state).toLowerCase() || 'idle'
    if (
      releaseState === 'loading' &&
      !hasText(releases.checkedAt) &&
      !hasText(releases.generatedAt) &&
      !isRecord(releases.summary) &&
      !list(releases.artifacts).length &&
      !isRecord(releases.registry)
    ) {
      replace(dom.releases, skeleton('releases', 'Loading release status…'))
      return
    }
    const fragment = h('div', { class: 'release-content' })
    const checked = hasText(releases.checkedAt)
      ? `Checked ${formatDateTime(releases.checkedAt)}`
      : ''
    const generated = hasText(releases.generatedAt)
      ? `Report generated ${formatDateTime(releases.generatedAt)}`
      : ''
    const meta = [checked, generated].filter(Boolean).join(' · ')
    const statusLine = h('div', { class: 'release-state-line' })
    if (releaseState === 'loading') {
      statusLine.append(
        h(
          'span',
          null,
          meta
            ? `Checking release status… Showing the last result. ${meta}`
            : 'Checking release status…'
        )
      )
    } else if (releaseState === 'error') {
      if (meta) statusLine.append(h('span', null, meta))
    } else if (releaseState === 'idle') {
      statusLine.append(
        stateText('Not checked', 'neutral'),
        h('span', null, 'Refresh to compare with published releases.')
      )
    } else if (releaseState === 'ready') {
      statusLine.append(stateText('Ready', 'success'))
      if (meta) statusLine.append(h('span', null, meta))
    } else {
      statusLine.append(stateText(humanize(releaseState), 'neutral'))
      if (meta) statusLine.append(h('span', null, meta))
    }
    if (statusLine.childNodes.length) fragment.append(statusLine)
    if (releaseState === 'error') {
      fragment.append(
        noticeBox(
          'warning',
          'Unavailable:',
          hasText(releases.error) ? releases.error : 'Release status could not be refreshed.'
        )
      )
    }
    const warnings = list(releases.warnings).filter(
      (warning) => hasText(warning) || isRecord(warning)
    )
    if (warnings.length) {
      fragment.append(
        noticeBox(
          'warning',
          'Warnings:',
          h(
            'ul',
            { class: 'compact-list' },
            warnings.map((warning) =>
              h('li', null, typeof warning === 'string' ? warning : formatValue(warning))
            )
          )
        )
      )
    }

    const summary = isRecord(releases.summary) ? releases.summary : null
    if (summary) {
      const summaryKeys = [
        'upToDate',
        'releaseRequired',
        'notReleased',
        'checkoutBehind',
        'unknown',
      ]
      const ordered = [
        ...summaryKeys.filter((key) => Object.prototype.hasOwnProperty.call(summary, key)),
        ...Object.keys(summary).filter((key) => !summaryKeys.includes(key)),
      ]
      const strip = h('dl', { class: 'summary-strip', 'aria-label': 'Release summary' })
      for (const key of ordered) {
        const value = Number.isFinite(Number(summary[key])) ? Number(summary[key]) : 0
        strip.append(
          h(
            'div',
            { class: 'summary-item', dataset: { tone: summaryTone(key, value) } },
            h('dt', null, summaryLabel(key)),
            h('dd', null, String(value))
          )
        )
      }
      fragment.append(strip)
    }

    const artifacts = list(releases.artifacts).filter(isRecord)
    if (artifacts.length) {
      const table = h('table', { class: 'data-table release-table' })
      table.append(
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            ['Artifact', 'Local', 'Latest release', 'State'].map((label) =>
              h('th', { scope: 'col' }, label)
            )
          )
        )
      )
      const body = h('tbody')
      for (const artifact of artifacts) {
        const latest = isRecord(artifact.latest) ? artifact.latest : null
        let latestNode
        if (latest) {
          const tag = hasText(latest.tag) ? latest.tag : ''
          const version = hasText(latest.version) ? latest.version : ''
          if (tag || version) {
            latestNode = h(
              'div',
              { class: 'cell-stack' },
              h('span', { class: 'mono' }, tag || version),
              tag && version && version !== tag
                ? h('span', { class: 'cell-sub' }, `version ${version}`)
                : null
            )
          } else {
            latestNode = h('span', { class: 'muted' }, 'Published')
          }
        } else {
          latestNode = h('span', { class: 'muted' }, 'No published release')
        }
        const artifactState = hasText(artifact.state) ? humanize(artifact.state) : 'Unknown'
        const artifactStateTone = artifactTone(artifact.state)
        const artifactStateNode =
          artifactStateTone === 'warning' || artifactStateTone === 'danger'
            ? statusBadge(artifactState, artifactStateTone, { title: str(artifact.state) })
            : stateText(artifactState, artifactStateTone, { title: str(artifact.state) })
        const stateCell = h(
          'div',
          { class: 'cell-stack' },
          artifactStateNode,
          hasText(artifact.reason) ? h('span', { class: 'cell-sub' }, artifact.reason) : null
        )
        body.append(
          h(
            'tr',
            null,
            h(
              'td',
              null,
              h(
                'span',
                { class: 'version-name' },
                hasText(artifact.label)
                  ? artifact.label
                  : hasText(artifact.id)
                    ? artifact.id
                    : 'Artifact'
              )
            ),
            h(
              'td',
              null,
              hasText(artifact.localVersion)
                ? h('span', { class: 'mono' }, artifact.localVersion)
                : h('span', { class: 'muted' }, '—')
            ),
            h('td', null, latestNode),
            h('td', null, stateCell)
          )
        )
      }
      table.append(body)
      fragment.append(
        h(
          'div',
          { class: 'release-block' },
          h('h3', null, 'Artifacts'),
          h(
            'div',
            {
              class: 'table-wrap',
              role: 'region',
              'aria-label': 'Release artifacts',
              tabindex: '0',
            },
            table
          )
        )
      )
    } else if (releaseState === 'ready') {
      fragment.append(h('p', { class: 'empty' }, 'No release artifacts reported.'))
    }

    const releaseRegistry = isRecord(releases.registry) ? releases.registry : null
    const registryBlock = h(
      'div',
      { class: 'release-block release-registry' },
      h('h3', null, 'Registry')
    )
    if (!releaseRegistry) {
      registryBlock.append(h('p', { class: 'empty' }, 'Registry status has not been checked.'))
    } else {
      const regState = hasText(releaseRegistry.state) ? releaseRegistry.state : 'unknown'
      const regTone = releaseRegistryTone(regState)
      const regFacts = []
      regFacts.push([
        'State',
        regTone === 'warning' || regTone === 'danger'
          ? statusBadge(humanize(regState), regTone, { title: regState })
          : stateText(humanize(regState), regTone, { title: regState }),
      ])
      if (hasText(releaseRegistry.url)) regFacts.push(['URL', linkNode(releaseRegistry.url, '—')])
      const missing =
        Array.isArray(releaseRegistry.missing) && releaseRegistry.missing.length
          ? releaseRegistry.missing.map(formatValue).join(', ')
          : hasText(releaseRegistry.missing)
            ? releaseRegistry.missing
            : ''
      if (missing) regFacts.push(['Missing', missing])
      const errors =
        Array.isArray(releaseRegistry.errors) && releaseRegistry.errors.length
          ? releaseRegistry.errors.map(formatValue).join('; ')
          : hasText(releaseRegistry.errors)
            ? releaseRegistry.errors
            : ''
      if (errors) regFacts.push(['Errors', errors])
      if (hasText(releaseRegistry.reason)) regFacts.push(['Reason', releaseRegistry.reason])
      const dl = h('dl', { class: 'registry-facts release-registry-facts' })
      for (const [label, value] of regFacts) {
        dl.append(
          h(
            'div',
            { class: 'registry-fact' },
            h('dt', { class: 'fact-label' }, label),
            h('dd', { class: 'fact-value' }, value)
          )
        )
      }
      registryBlock.append(dl)
    }
    fragment.append(registryBlock)
    replace(dom.releases, fragment)
  }

  function updateReleaseButton() {
    if (!dom.releasesRefresh) return
    const releaseState = str(app.state?.releases?.state).toLowerCase()
    const busy = app.releasePending || releaseState === 'loading'
    dom.releasesRefresh.disabled = busy || !app.token
    dom.releasesRefresh.classList.toggle('is-busy', busy)
    dom.releasesRefresh.textContent = busy ? 'Refreshing…' : 'Refresh releases'
    dom.releasesRefresh.setAttribute('aria-busy', busy ? 'true' : 'false')
    if (busy) dom.releasesRefresh.title = 'Release status is already loading.'
    else if (!app.token) dom.releasesRefresh.title = 'Not connected to the dev server yet.'
    else dom.releasesRefresh.removeAttribute('title')
  }

  function buildParamField(param, formId) {
    const name = str(param.name)
    const type = ['select', 'boolean', 'text', 'version'].includes(param.type) ? param.type : 'text'
    const id = `${formId}-${safeId(name)}`
    const labelText = hasText(param.label) ? param.label : name
    const help = hasText(param.help) ? param.help : ''
    const helpId = help ? `${id}-help` : null
    const helpNode = helpId ? h('p', { class: 'field-help', id: helpId }, help) : null
    const describedBy = helpId || null
    if (type === 'boolean') {
      const checked = param.default === true || param.default === 'true'
      const input = h('input', {
        type: 'checkbox',
        id,
        name,
        checked,
        'aria-describedby': describedBy,
      })
      return h(
        'div',
        { class: 'param param-check' },
        input,
        h('label', { for: id }, labelText),
        helpNode
      )
    }
    let control
    if (type === 'select') {
      const options = list(param.options).map((option) =>
        isRecord(option)
          ? {
              value: str(option.value),
              label: hasText(option.label) ? str(option.label) : str(option.value),
            }
          : { value: str(option), label: str(option) }
      )
      const rawDefault = param.default
      const defaultStr = rawDefault === undefined || rawDefault === null ? '' : str(rawDefault)
      const matched = options.some((option) => option.value === defaultStr)
      control = h('select', {
        class: 'input',
        id,
        name,
        required: Boolean(param.required),
        'aria-describedby': describedBy,
      })
      if (defaultStr === '' && !param.required)
        control.append(h('option', { value: '', selected: true }, 'Choose…'))
      for (const option of options) {
        control.append(
          h(
            'option',
            { value: option.value, selected: matched && option.value === defaultStr },
            option.label
          )
        )
      }
    } else {
      const value = param.default === undefined || param.default === null ? '' : str(param.default)
      control = h('input', {
        type: 'text',
        class: `input${type === 'version' ? ' mono' : ''}`,
        id,
        name,
        value,
        placeholder: hasText(param.placeholder) ? param.placeholder : null,
        required: Boolean(param.required),
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-describedby': describedBy,
      })
    }
    return h('div', { class: 'param' }, h('label', { for: id }, labelText), control, helpNode)
  }

  function buildActionRow(action) {
    const actionId = str(action.id)
    const effectKey = normalizeEffect(action.effect)
    const label = hasText(action.label) ? action.label : actionId
    const description = hasText(action.description) ? action.description : ''
    const formId = `action-${safeId(actionId)}`
    const form = h('form', {
      class: 'action-item',
      id: formId,
      dataset: { actionId, effect: effectKey },
    })
    form.append(h('h5', { class: 'action-title' }, label))
    if (description) form.append(h('p', { class: 'action-desc' }, description))
    if (actionId === 'release.adapters') {
      form.append(
        h(
          'p',
          { class: 'action-note' },
          'Shared adapter changes may need ',
          h('code', null, 'shared=all'),
          ' or ',
          h('code', null, 'shared=selected'),
          '.'
        )
      )
    }
    const params = list(action.params).filter((param) => isRecord(param) && hasText(param.name))
    if (params.length) {
      form.append(
        h(
          'div',
          { class: 'action-params' },
          params.map((param) => buildParamField(param, formId))
        )
      )
    }
    const reasonId = `${formId}-reason`
    return h(
      'tr',
      { class: 'action-row', dataset: { actionId, effect: effectKey } },
      h('td', { class: 'cell-action', 'data-label': 'Action' }, form),
      h(
        'td',
        { class: 'cell-action-control', 'data-label': 'Run' },
        h(
          'button',
          {
            type: 'submit',
            form: formId,
            class: `btn btn-${effectKey}`,
            dataset: { focusKey: `submit-${actionId}` },
            'aria-describedby': reasonId,
          },
          label
        ),
        h('p', { class: 'control-reason', id: reasonId, hidden: true })
      )
    )
  }

  function buildActionBand(effectKey, actions) {
    const info = effectInfo[effectKey]
    const headingId = `action-band-${effectKey}-heading`
    const band = h('section', {
      class: `action-band action-band-${effectKey}`,
      'aria-labelledby': headingId,
    })
    band.append(
      h('h3', { class: 'band-title', id: headingId }, info.title),
      h('p', { class: 'band-desc' }, info.blurb)
    )
    const groups = new Map()
    for (const action of actions) {
      const group = hasText(action.group) ? action.group : 'Other'
      if (!groups.has(group)) groups.set(group, [])
      groups.get(group).push(action)
    }
    const table = h('table', { class: 'data-table action-table' })
    table.append(
      h(
        'thead',
        null,
        h('tr', null, h('th', { scope: 'col' }, 'Action'), h('th', { scope: 'col' }, 'Run'))
      )
    )
    const body = h('tbody')
    for (const [group, groupActions] of groups) {
      body.append(
        h(
          'tr',
          { class: 'action-group-row' },
          h('th', { class: 'action-group-title', colspan: '2', scope: 'colgroup' }, group)
        )
      )
      for (const action of groupActions) body.append(buildActionRow(action))
    }
    table.append(body)
    band.append(
      h(
        'div',
        {
          class: 'table-wrap action-table-wrap',
          role: 'region',
          'aria-label': `${info.title} table`,
          tabindex: '0',
        },
        table
      )
    )
    return band
  }

  function buildCatalogProblem() {
    const box = h(
      'div',
      { class: 'actions-unavailable' },
      noticeBox('warning', 'Actions unavailable:', app.catalogError.message)
    )
    if (hasText(app.catalogError.output)) {
      box.append(
        h(
          'details',
          { class: 'banner-details' },
          h('summary', null, 'Show output'),
          h('pre', { class: 'output', tabindex: '0' }, urlTextNode(app.catalogError.output))
        )
      )
    }
    box.append(
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          'data-retry-catalog': 'true',
          'data-focus-key': 'retry-catalog',
        },
        app.token ? 'Retry catalog' : 'Retry connection'
      )
    )
    return box
  }

  function renderActionSet(container, effects, actions, emptyMessage) {
    if (!container) return
    if (app.catalogLoading) {
      replace(
        container,
        skeleton(
          'actions',
          effects.includes('production') ? 'Loading production actions…' : 'Loading actions…',
          { bands: effects }
        )
      )
      return
    }
    if (app.catalogError) {
      replace(container, buildCatalogProblem())
      return
    }
    const bands = []
    for (const effectKey of effectOrder) {
      if (!effects.includes(effectKey)) continue
      const inBand = actions.filter((action) => normalizeEffect(action.effect) === effectKey)
      if (inBand.length) bands.push(buildActionBand(effectKey, inBand))
    }
    if (bands.length) replace(container, bands)
    else replace(container, h('p', { class: 'empty' }, emptyMessage))
  }

  function renderActions() {
    const ordinary = catalogActions().filter(
      (action) =>
        hasText(action.id) &&
        !str(action.id).startsWith('clara.service.') &&
        !str(action.id).startsWith('registry.')
    )
    const localActions = ordinary.filter(
      (action) => normalizeEffect(action.effect) !== 'production'
    )
    const productionActions = ordinary.filter(
      (action) => normalizeEffect(action.effect) === 'production'
    )
    renderActionSet(
      dom.actions,
      ['local', 'install'],
      localActions,
      'No local or install actions are available for this platform.'
    )
    renderActionSet(
      dom.productionActions,
      ['production'],
      productionActions,
      'No production actions are available for this platform.'
    )
    syncActionAvailability()
  }

  function renderFooter() {
    if (!dom.footerMeta) return
    if (!app.bootstrap) {
      dom.footerMeta.textContent = ''
      return
    }
    const port = app.bootstrap.server?.port
    const startedAt = app.bootstrap.server?.startedAt
    const bits = []
    if (port !== undefined && port !== null) bits.push(`dev server :${port}`)
    if (hasText(startedAt)) bits.push(`started ${formatDateTime(startedAt)}`)
    dom.footerMeta.textContent = bits.join(' · ')
  }

  function renderUnavailable(message) {
    app.stateUnavailable = message
    dom.generatedAt.textContent = 'State unavailable'
    const unavailable = noticeBox('warning', 'Unavailable:', message)
    replace(dom.overview, unavailable)
    replace(
      dom.services,
      noticeBox('warning', 'Unavailable:', 'Service state could not be loaded.')
    )
    replace(
      dom.versions,
      noticeBox('warning', 'Unavailable:', 'Version state could not be loaded.')
    )
    replace(dom.storage, noticeBox('warning', 'Unavailable:', 'Storage sizes could not be loaded.'))
    replace(
      dom.releases,
      noticeBox('warning', 'Unavailable:', 'Release status could not be loaded.')
    )
    if (!app.catalogLoading) renderActions()
    renderHeader()
    syncActionAvailability()
    updateReleaseButton()
  }

  function updateRefreshButton() {
    if (!dom.refreshButton) return
    const busy = app.booting || app.stateLoading
    dom.refreshButton.disabled = busy
    dom.refreshButton.classList.toggle('is-busy', busy)
    dom.refreshButton.textContent = busy ? 'Refreshing…' : 'Refresh'
    dom.refreshButton.setAttribute('aria-busy', busy ? 'true' : 'false')
  }

  return {
    catalogActions,
    catalogActionById,
    renderHeader,
    addFact,
    renderOverview,
    summarizeReasons,
    desiredText,
    reachableBadge,
    buildServiceVersionCell,
    buildServiceTable,
    renderServices,
    buildRegistryBlock,
    isAdapterEntry,
    installedVersionCell,
    buildVersionTable,
    renderVersions,
    renderStorage,
    updateStorageButton,
    summaryLabel,
    summaryTone,
    renderReleases,
    updateReleaseButton,
    buildParamField,
    buildActionForm,
    buildActionBand,
    renderActions,
    renderFooter,
    renderUnavailable,
    updateRefreshButton,
  }
}
