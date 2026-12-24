import { describe, expect, it } from 'vitest'
import type { ClaraFormField, ClaraForm, ClaraThread } from '@clara/api-contract'
import {
  composerCanSend,
  composerSettingsOnly,
  composerRequestCount,
  defaultComposerSelection,
  initialFormAnswers,
  resolveComposerSelection,
  type ComposerRequestSelection,
} from './composer-requests'

function form(id: string): ClaraForm {
  return {
    id,
    threadID: 'thread-1',
    title: `Question ${id}`,
    fields: [] as unknown as ClaraForm['fields'],
  }
}

describe('composerRequestCount', () => {
  it('counts pending forms and the plan-ready handoff', () => {
    expect(composerRequestCount([], false)).toBe(0)
    expect(composerRequestCount([form('a'), form('b')], false)).toBe(2)
    expect(composerRequestCount([], true)).toBe(1)
    expect(composerRequestCount([form('a')], true)).toBe(2)
  })
})

describe('composerCanSend', () => {
  const base = { text: '', formTouched: false, hasActiveForm: false }

  it('allows Send with a message or a touched form', () => {
    expect(composerCanSend(base)).toBe(false)
    expect(composerCanSend({ ...base, text: 'Hello' })).toBe(true)
    expect(composerCanSend({ ...base, hasActiveForm: true })).toBe(false)
    expect(composerCanSend({ ...base, hasActiveForm: true, formTouched: true })).toBe(true)
    expect(composerCanSend({ ...base, hasActiveForm: true, text: 'Hello' })).toBe(true)
  })
})

describe('composerSettingsOnly', () => {
  const base = {
    thread: {
      id: 'thread-1',
      mode: { kind: 'act', label: 'Act', optionID: 'build', planAvailable: true },
    } as ClaraThread,
    staged: { mode: { mode: 'plan' as const, label: 'Plan' } },
    text: '  ',
    fileCount: 0,
    editing: false,
    formTouched: false,
  }

  it('allows an empty send for a staged Plan/Act or custom mode', () => {
    expect(composerSettingsOnly(base)).toBe(true)
    expect(
      composerSettingsOnly({ ...base, staged: { mode: { optionID: 'auto', label: 'Auto' } } })
    ).toBe(true)
  })

  it('allows an empty send for a staged model', () => {
    const thread = { ...base.thread, model: { id: 'a', providerID: 'p' } }
    const send = (id: string, variant?: string) =>
      composerSettingsOnly({
        ...base,
        thread,
        staged: { model: { id, providerID: 'p', ...(variant ? { variant } : {}) } },
      })
    expect(send('b')).toBe(true)
    expect(send('a', 'high')).toBe(true)
    expect(send('a')).toBe(false)
  })

  it('needs a mode that differs from the thread', () => {
    expect(composerSettingsOnly({ ...base, staged: {} })).toBe(false)
    expect(composerSettingsOnly({ ...base, staged: { mode: { mode: 'act' } } })).toBe(false)
    expect(composerSettingsOnly({ ...base, thread: undefined })).toBe(false)
  })

  it('leaves every other send to the normal path', () => {
    expect(composerSettingsOnly({ ...base, text: 'Hello' })).toBe(false)
    expect(composerSettingsOnly({ ...base, fileCount: 1 })).toBe(false)
    expect(composerSettingsOnly({ ...base, editing: true })).toBe(false)
    expect(composerSettingsOnly({ ...base, formTouched: true })).toBe(false)
  })
})

describe('defaultComposerSelection', () => {
  it('selects the first form', () => {
    expect(defaultComposerSelection([form('a'), form('b')])).toEqual({
      kind: 'form',
      formID: 'a',
    })
  })

  it('selects nothing when the thread is idle', () => {
    expect(defaultComposerSelection([])).toBe('none')
  })
})

describe('resolveComposerSelection', () => {
  it('keeps a valid form selection', () => {
    expect(resolveComposerSelection([form('a'), form('b')], { kind: 'form', formID: 'b' })).toEqual(
      { kind: 'form', formID: 'b' }
    )
  })

  it('falls back when the selected form disappears', () => {
    expect(resolveComposerSelection([form('b')], { kind: 'form', formID: 'a' })).toEqual({
      kind: 'form',
      formID: 'b',
    })
  })

  it('falls back to nothing when no form remains', () => {
    expect(resolveComposerSelection([], { kind: 'form', formID: 'a' })).toBe('none')
  })

  it('keeps an explicit message-only choice', () => {
    const choice: ComposerRequestSelection = 'none'
    expect(resolveComposerSelection([form('a')], choice)).toBe('none')
  })

  it('defaults when no explicit choice exists', () => {
    expect(resolveComposerSelection([form('a')], null)).toEqual({
      kind: 'form',
      formID: 'a',
    })
  })
})

describe('initialFormAnswers', () => {
  it('seeds visible fields from their defaults', () => {
    const fields = [
      { key: 'name', type: 'string', default: 'checkout' },
      { key: 'replicas', type: 'integer', default: 3 },
      { key: 'confirm', type: 'boolean', default: true },
      {
        key: 'regions',
        type: 'multiselect',
        default: ['eu'],
        options: [{ value: 'eu', label: 'Europe' }],
      },
      { key: 'secret', type: 'string', hidden: true, default: 'hidden' },
    ] as ClaraFormField[]

    expect(initialFormAnswers(fields)).toEqual({
      name: 'checkout',
      replicas: 3,
      confirm: true,
      regions: ['eu'],
    })
  })
})
