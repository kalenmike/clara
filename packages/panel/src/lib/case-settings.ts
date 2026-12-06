import type { PanelCasesControl, PanelCasesTarget, PanelCasesUpdate } from '@clara/shared-types'

/** Matches the hub settings default, so an older snapshot still renders. */
const DEFAULT_MIN_SUMMARY_INTERVAL_MS = 120_000
const MAX_CASES_THRESHOLD = 1_000
export const MAX_CASES_MIN_SUMMARY_INTERVAL_MS = 7 * 24 * 60 * 60 * 1_000

/** The card keeps numbers as text so an empty input stays editable. */
export type CasesFormState = {
  enabled: boolean
  target: PanelCasesTarget
  adapterId: string
  provider: string
  model: string
  userTurnThreshold: string
  assistantMessageInterval: string
  /** Stored in milliseconds; entered as seconds. Blank means no minimum. */
  minSummaryIntervalMs: string
}

export type CasesField =
  | 'adapterId'
  | 'provider'
  | 'model'
  | 'userTurnThreshold'
  | 'assistantMessageInterval'
  | 'minSummaryIntervalMs'

type CasesValidation = { ok: true } | { ok: false; field: CasesField; message: string }

export function toCasesForm(cases: PanelCasesControl): CasesFormState {
  const minSummaryIntervalMs = cases.minSummaryIntervalMs ?? DEFAULT_MIN_SUMMARY_INTERVAL_MS
  return {
    enabled: cases.enabled,
    target: cases.target,
    adapterId: cases.adapterId,
    provider: cases.provider,
    model: cases.model,
    userTurnThreshold: String(cases.userTurnThreshold),
    assistantMessageInterval: String(cases.assistantMessageInterval),
    minSummaryIntervalMs:
      minSummaryIntervalMs > 0 ? String(Math.round(minSummaryIntervalMs / 1_000)) : '',
  }
}

/** Build the edit payload. Call only after `validateCasesForm` accepts it. */
export function fromCasesForm(form: CasesFormState): PanelCasesUpdate {
  const fixed = form.target === 'fixed'
  const interval = parseInterval(form.minSummaryIntervalMs)
  return {
    enabled: form.enabled,
    target: form.target,
    adapterId: fixed ? form.adapterId.trim() : '',
    provider: fixed ? form.provider.trim() : '',
    model: fixed ? form.model.trim() : '',
    userTurnThreshold: Number(form.userTurnThreshold.trim()),
    assistantMessageInterval: Number(form.assistantMessageInterval.trim()),
    minSummaryIntervalMs: interval.ok ? interval.value : 0,
  }
}

export function validateCasesForm(form: CasesFormState): CasesValidation {
  if (form.target === 'fixed') {
    if (!form.adapterId.trim()) {
      return { ok: false, field: 'adapterId', message: 'Choose an adapter for the fixed target.' }
    }
    if (!form.provider.trim()) {
      return { ok: false, field: 'provider', message: 'Choose a provider for the fixed target.' }
    }
    if (!form.model.trim()) {
      return { ok: false, field: 'model', message: 'Choose a model for the fixed target.' }
    }
  }

  const users = parseThreshold(form.userTurnThreshold)
  if (!users.ok) return { ok: false, field: 'userTurnThreshold', message: users.message }

  const assistant = parseThreshold(form.assistantMessageInterval)
  if (!assistant.ok) {
    return { ok: false, field: 'assistantMessageInterval', message: assistant.message }
  }

  const interval = parseInterval(form.minSummaryIntervalMs)
  if (!interval.ok) return { ok: false, field: 'minSummaryIntervalMs', message: interval.message }

  return { ok: true }
}

export function casesFormChanged(form: CasesFormState, server: CasesFormState): boolean {
  return (
    form.enabled !== server.enabled ||
    form.target !== server.target ||
    form.adapterId !== server.adapterId ||
    form.provider !== server.provider ||
    form.model !== server.model ||
    form.userTurnThreshold !== server.userTurnThreshold ||
    form.assistantMessageInterval !== server.assistantMessageInterval ||
    form.minSummaryIntervalMs !== server.minSummaryIntervalMs
  )
}

export function casesTargetLabel(target: PanelCasesTarget): string {
  return target === 'fixed' ? 'Specific adapter/model' : 'Same as thread'
}

function parseThreshold(raw: string): { ok: true; value: number } | { ok: false; message: string } {
  const value = raw.trim()
  if (!value) return { ok: false, message: 'Enter a whole number of at least 1.' }
  if (!/^\d+$/.test(value)) return { ok: false, message: 'Use a whole number of at least 1.' }
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1 || number > MAX_CASES_THRESHOLD) {
    return { ok: false, message: `Use a whole number between 1 and ${MAX_CASES_THRESHOLD}.` }
  }
  return { ok: true, value: number }
}

function parseInterval(raw: string): { ok: true; value: number } | { ok: false; message: string } {
  const value = raw.trim()
  if (!value) return { ok: true, value: 0 }
  if (!/^\d+$/.test(value)) {
    return { ok: false, message: 'Use a whole number of seconds, or leave it blank.' }
  }
  const milliseconds = Number(value) * 1_000
  if (!Number.isSafeInteger(milliseconds) || milliseconds > MAX_CASES_MIN_SUMMARY_INTERVAL_MS) {
    return { ok: false, message: 'That interval is too large.' }
  }
  return { ok: true, value: milliseconds }
}
