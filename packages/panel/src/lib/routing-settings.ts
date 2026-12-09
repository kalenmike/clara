import type {
  PanelRoutingControl,
  PanelRoutingScope,
  PanelRoutingUpdate,
} from '@clara/shared-types'

/** The workspace row is the only scope this card edits directly. */
export type RoutingFormState = {
  adapter: string
  provider: string
  model: string
}

export type RoutingField = 'adapter' | 'provider' | 'model'

type RoutingValidation = { ok: true } | { ok: false; field: RoutingField; message: string }

export function workspaceRoutingScope(routing: PanelRoutingControl): PanelRoutingScope | undefined {
  return routing.scopes.find((scope) => scope.scopeType === 'workspace')
}

export function toRoutingForm(routing: PanelRoutingControl): RoutingFormState {
  const workspace = workspaceRoutingScope(routing)
  return {
    adapter: workspace?.adapter ?? '',
    provider: workspace?.provider ?? '',
    model: workspace?.model ?? '',
  }
}

/** Build a workspace edit. An empty selection clears the workspace row. */
export function fromRoutingForm(form: RoutingFormState, workspace?: string): PanelRoutingUpdate {
  return {
    ...(workspace ? { workspace } : {}),
    scopeType: 'workspace',
    adapter: form.adapter.trim(),
    provider: form.provider.trim(),
    model: form.model.trim(),
  }
}

/**
 * Routing values resolve independently, but the card lists a provider catalog
 * per adapter, so a model or provider without an adapter cannot be chosen here.
 */
export function validateRoutingForm(form: RoutingFormState): RoutingValidation {
  const adapter = form.adapter.trim()
  const provider = form.provider.trim()
  const model = form.model.trim()

  if (!adapter && (provider || model)) {
    return {
      ok: false,
      field: 'adapter',
      message: 'Choose an adapter before choosing a provider or model.',
    }
  }
  if (model && !provider) {
    return { ok: false, field: 'provider', message: 'Choose a provider before choosing a model.' }
  }
  return { ok: true }
}

export function routingFormChanged(form: RoutingFormState, saved: RoutingFormState): boolean {
  return (
    form.adapter !== saved.adapter || form.provider !== saved.provider || form.model !== saved.model
  )
}

/** Build the edit that removes one scope row and restores inheritance. */
export function clearRoutingUpdate(
  scope: Pick<PanelRoutingScope, 'scopeType' | 'scopeId'>
): PanelRoutingUpdate {
  return {
    scopeType: scope.scopeType,
    ...(scope.scopeType === 'workspace' ? {} : { scopeId: scope.scopeId }),
  }
}

export function routingSelectionLabel(scope: PanelRoutingScope): string {
  const values = [scope.adapter, scope.provider, scope.model].filter(Boolean)
  return values.length ? values.join(' · ') : 'Inherits'
}

export function routingScopeLabel(scope: PanelRoutingScope): string {
  if (scope.scopeType === 'workspace') return 'Workspace'
  return `${capitalize(scope.scopeType)} · ${scope.scopeId}`
}

function capitalize(value: string): string {
  return value.length ? `${value[0]?.toUpperCase() ?? ''}${value.slice(1)}` : value
}
