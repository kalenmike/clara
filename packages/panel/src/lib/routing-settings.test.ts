import { describe, expect, it } from 'vitest'
import type { PanelRoutingControl, PanelRoutingScope } from '@clara/shared-types'
import {
  clearRoutingUpdate,
  fromRoutingForm,
  routingFormChanged,
  routingScopeLabel,
  routingSelectionLabel,
  toRoutingForm,
  validateRoutingForm,
  workspaceRoutingScope,
  type RoutingFormState,
} from './routing-settings.ts'

function scope(overrides: Partial<PanelRoutingScope> = {}): PanelRoutingScope {
  return {
    scopeType: 'workspace',
    scopeId: '/tmp/workspace',
    adapter: '',
    provider: '',
    model: '',
    updatedAt: new Date(0).toISOString(),
    ...overrides,
  }
}

function routing(scopes: PanelRoutingScope[] = []): PanelRoutingControl {
  return {
    workspace: '/tmp/workspace',
    scopes,
  }
}

function form(overrides: Partial<RoutingFormState> = {}): RoutingFormState {
  return { adapter: '', provider: '', model: '', ...overrides }
}

describe('routing settings form', () => {
  it('finds the workspace row and converts it to form values', () => {
    const control = routing([
      scope({ adapter: 'opencode', provider: 'opencode', model: 'gpt-5' }),
      scope({ scopeType: 'step', scopeId: 'plan', model: 'other' }),
    ])
    expect(workspaceRoutingScope(control)?.scopeId).toBe('/tmp/workspace')
    expect(toRoutingForm(control)).toEqual({
      adapter: 'opencode',
      provider: 'opencode',
      model: 'gpt-5',
    })
  })

  it('returns empty form values when the workspace row is absent', () => {
    expect(toRoutingForm(routing())).toEqual({ adapter: '', provider: '', model: '' })
  })

  it('builds a workspace edit and trims each selection', () => {
    expect(
      fromRoutingForm(
        form({ adapter: ' opencode ', provider: ' opencode ', model: ' gpt-5 ' }),
        '/tmp/workspace'
      )
    ).toEqual({
      workspace: '/tmp/workspace',
      scopeType: 'workspace',
      adapter: 'opencode',
      provider: 'opencode',
      model: 'gpt-5',
    })
  })

  it('builds an empty workspace edit to clear the row', () => {
    expect(fromRoutingForm(form())).toEqual({
      scopeType: 'workspace',
      adapter: '',
      provider: '',
      model: '',
    })
  })

  it('requires an adapter for a provider or model and a provider for a model', () => {
    expect(validateRoutingForm(form({ provider: 'opencode' }))).toMatchObject({
      ok: false,
      field: 'adapter',
    })
    expect(validateRoutingForm(form({ model: 'gpt-5' }))).toMatchObject({
      ok: false,
      field: 'adapter',
    })
    expect(validateRoutingForm(form({ adapter: 'opencode', model: 'gpt-5' }))).toMatchObject({
      ok: false,
      field: 'provider',
    })
    expect(validateRoutingForm(form({ adapter: 'opencode' }))).toEqual({ ok: true })
    expect(
      validateRoutingForm(form({ adapter: 'opencode', provider: 'opencode', model: 'gpt-5' }))
    ).toEqual({ ok: true })
    expect(validateRoutingForm(form())).toEqual({ ok: true })
  })

  it('detects changes against the saved form', () => {
    const saved = form({ adapter: 'opencode', provider: 'opencode', model: 'gpt-5' })
    expect(routingFormChanged(saved, form({ ...saved }))).toBe(false)
    expect(routingFormChanged(form({ ...saved, model: 'other' }), saved)).toBe(true)
    expect(routingFormChanged(form({ ...saved, provider: '' }), saved)).toBe(true)
  })

  it('builds a clear edit for the workspace and for named scopes', () => {
    expect(clearRoutingUpdate(scope({ scopeId: 'workspace' }))).toEqual({
      scopeType: 'workspace',
    })
    expect(clearRoutingUpdate(scope({ scopeType: 'step', scopeId: 'plan' }))).toEqual({
      scopeType: 'step',
      scopeId: 'plan',
    })
  })

  it('labels selections and scopes for the read-only list', () => {
    expect(
      routingSelectionLabel(scope({ adapter: 'opencode', provider: 'openai', model: 'gpt-5' }))
    ).toBe('opencode · openai · gpt-5')
    expect(routingSelectionLabel(scope())).toBe('Inherits')
    expect(routingScopeLabel(scope())).toBe('Workspace')
    expect(routingScopeLabel(scope({ scopeType: 'pipeline', scopeId: 'std:software' }))).toBe(
      'Pipeline · std:software'
    )
  })
})
