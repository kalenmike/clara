// Short-lived, one-time previews bind a confirmation dialog to the exact action
// and parameter values the developer reviewed.

import { randomUUID } from 'node:crypto'

export class PreviewError extends Error {
  constructor(message, code = 'preview_required') {
    super(message)
    this.name = 'PreviewError'
    this.code = code
  }
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export class PreviewStore {
  constructor({ now = Date.now, ttlMs = 10 * 60_000, createID = randomUUID } = {}) {
    this.now = now
    this.ttlMs = ttlMs
    this.createID = createID
    this.entries = new Map()
  }

  prune() {
    const current = this.now()
    for (const [id, entry] of this.entries) {
      if (entry.expiresAtMs <= current) this.entries.delete(id)
    }
  }

  create({ actionID, params, command, followUpCommand, effects, warning, output, exitCode }) {
    this.prune()
    const id = this.createID()
    const expiresAtMs = this.now() + this.ttlMs
    const entry = {
      previewID: id,
      actionID,
      params,
      command,
      followUpCommand,
      effects,
      warning,
      output,
      exitCode,
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      canonicalParams: canonical(params),
      used: false,
    }
    this.entries.set(id, entry)
    return entry
  }

  require(previewID, actionID, params) {
    this.prune()
    if (typeof previewID !== 'string' || !previewID) {
      throw new PreviewError('Preview this action and confirm it before running.')
    }
    const entry = this.entries.get(previewID)
    if (!entry) throw new PreviewError('This preview expired or was already used. Preview again.')
    if (entry.used) throw new PreviewError('This preview was already used. Preview again.')
    if (entry.actionID !== actionID || entry.canonicalParams !== canonical(params)) {
      throw new PreviewError('The action or its options changed after preview. Preview again.')
    }
    return entry
  }

  consume(previewID) {
    const entry = this.entries.get(previewID)
    if (entry) {
      entry.used = true
      this.entries.delete(previewID)
    }
  }
}

export function publicPreview(entry) {
  const preview = {
    previewID: entry.previewID,
    actionID: entry.actionID,
    params: entry.params,
    command: entry.command,
    effects: entry.effects,
    expiresAt: entry.expiresAt,
  }
  if (entry.followUpCommand) preview.followUpCommand = entry.followUpCommand
  if (entry.warning) preview.warning = entry.warning
  if (entry.output !== undefined) preview.output = entry.output
  if (entry.exitCode !== undefined) preview.exitCode = entry.exitCode
  return preview
}
