import { describe, expect, it } from 'vitest'
import type { PanelCasesControl } from '@clara/shared-types'
import {
  casesFormChanged,
  casesTargetLabel,
  fromCasesForm,
  MAX_CASES_MIN_SUMMARY_INTERVAL_MS,
  toCasesForm,
  validateCasesForm,
  type CasesFormState,
} from './case-settings.ts'

function control(overrides: Partial<PanelCasesControl> = {}): PanelCasesControl {
  return {
    enabled: false,
    target: 'thread',
    adapterId: '',
    provider: '',
    model: '',
    userTurnThreshold: 3,
    assistantMessageInterval: 10,
    minSummaryIntervalMs: 120_000,
    ...overrides,
  }
}

function form(overrides: Partial<CasesFormState> = {}): CasesFormState {
  return {
    enabled: true,
    target: 'thread',
    adapterId: '',
    provider: '',
    model: '',
    userTurnThreshold: '3',
    assistantMessageInterval: '10',
    minSummaryIntervalMs: '120',
    ...overrides,
  }
}

describe('case settings form', () => {
  it('converts stored milliseconds into seconds for the form', () => {
    expect(toCasesForm(control({ minSummaryIntervalMs: 90_000 }))).toMatchObject({
      userTurnThreshold: '3',
      assistantMessageInterval: '10',
      minSummaryIntervalMs: '90',
    })
    expect(toCasesForm(control({ minSummaryIntervalMs: 0 })).minSummaryIntervalMs).toBe('')
  })

  it('clears the fixed fields when the target follows the thread', () => {
    const update = fromCasesForm(
      form({ target: 'thread', adapterId: 'adapter-1', provider: 'p', model: 'm' })
    )
    expect(update).toMatchObject({
      target: 'thread',
      adapterId: '',
      provider: '',
      model: '',
    })
  })

  it('keeps fixed adapter, provider, and model when the target is fixed', () => {
    const update = fromCasesForm(
      form({
        target: 'fixed',
        adapterId: ' adapter-1 ',
        provider: ' opencode ',
        model: ' gpt-5 ',
        minSummaryIntervalMs: '',
      })
    )
    expect(update).toMatchObject({
      target: 'fixed',
      adapterId: 'adapter-1',
      provider: 'opencode',
      model: 'gpt-5',
      minSummaryIntervalMs: 0,
    })
  })

  it('requires every fixed field', () => {
    expect(validateCasesForm(form({ target: 'fixed' }))).toMatchObject({
      ok: false,
      field: 'adapterId',
    })
    expect(validateCasesForm(form({ target: 'fixed', adapterId: 'adapter-1' }))).toMatchObject({
      ok: false,
      field: 'provider',
    })
    expect(
      validateCasesForm(form({ target: 'fixed', adapterId: 'adapter-1', provider: 'p' }))
    ).toMatchObject({ ok: false, field: 'model' })
    expect(
      validateCasesForm(
        form({ target: 'fixed', adapterId: 'adapter-1', provider: 'p', model: 'm' })
      )
    ).toEqual({ ok: true })
  })

  it('rejects zero, negative, fractional, and oversized thresholds', () => {
    for (const value of ['0', '-1', '1.5', 'abc', String(1_001), '']) {
      const result = validateCasesForm(form({ userTurnThreshold: value }))
      expect(result).toMatchObject({ ok: false, field: 'userTurnThreshold' })
    }
    expect(validateCasesForm(form({ assistantMessageInterval: '0' }))).toMatchObject({
      ok: false,
      field: 'assistantMessageInterval',
    })
  })

  it('treats a blank minimum interval as no minimum and rejects huge values', () => {
    expect(validateCasesForm(form({ minSummaryIntervalMs: '' }))).toEqual({ ok: true })
    expect(
      validateCasesForm(
        form({ minSummaryIntervalMs: String(MAX_CASES_MIN_SUMMARY_INTERVAL_MS / 1_000 + 1) })
      )
    ).toMatchObject({ ok: false, field: 'minSummaryIntervalMs' })
  })

  it('detects changes against the saved form', () => {
    const saved = form()
    expect(casesFormChanged(saved, form())).toBe(false)
    expect(casesFormChanged(form({ enabled: false }), saved)).toBe(true)
    expect(casesFormChanged(form({ model: 'm' }), saved)).toBe(true)
  })

  it('labels both targets for the selector', () => {
    expect(casesTargetLabel('thread')).toBe('Same as thread')
    expect(casesTargetLabel('fixed')).toBe('Specific adapter/model')
  })
})
