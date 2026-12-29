import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CircleNotchIcon, PlugsConnectedIcon, TrashIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import type {
  PanelModel,
  PanelModelProvider,
  PanelHarness,
  PanelRoutingCatalog,
  PanelRoutingControl,
  PanelRoutingScope,
} from '@clara/shared-types'
import {
  clearRoutingUpdate,
  fromRoutingForm,
  routingFormChanged,
  routingScopeLabel,
  routingSelectionLabel,
  toRoutingForm,
  validateRoutingForm,
  workspaceRoutingScope,
  type RoutingField,
  type RoutingFormState,
} from '../lib/routing-settings.ts'
import { getPanelHubClient } from '../lib/hub-api.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { Label } from '@clara/ui/components/label'
import { Heading, List, ListItem, Text } from '@clara/ui/components/typography'

/**
 * Engine routing defaults for this workspace. The controls edit the workspace
 * adapter, provider, and model, and let the operator clear a more specific
 * scope that was written from the CLI or Lab. When embedded inside the
 * orchestration card it renders as a bordered subsection without card chrome.
 */
export function RoutingSettingsCard({
  routing,
  harnesses,
  embedded = false,
  onChanged,
}: {
  routing: PanelRoutingControl
  harnesses: PanelHarness[]
  embedded?: boolean
  onChanged: () => void
}) {
  const [current, setCurrent] = useState(routing)
  const [form, setForm] = useState<RoutingFormState>(() => toRoutingForm(routing))
  const [pending, setPending] = useState<string>()
  const [attempted, setAttempted] = useState(false)
  const [error, setError] = useState<string>()
  const [catalog, setCatalog] = useState<PanelRoutingCatalog>()
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState<string>()
  const { redact } = usePeek()

  useEffect(() => {
    setCurrent(routing)
  }, [routing])

  const workspace = workspaceRoutingScope(current)
  const serverAdapter = workspace?.adapter ?? ''
  const serverProvider = workspace?.provider ?? ''
  const serverModel = workspace?.model ?? ''
  const saved = useMemo<RoutingFormState>(
    () => ({ adapter: serverAdapter, provider: serverProvider, model: serverModel }),
    [serverAdapter, serverProvider, serverModel]
  )

  // Rebuild only when the saved values change, so the five-second snapshot poll
  // does not overwrite an in-progress edit.
  useEffect(() => {
    setForm(saved)
  }, [saved])

  useEffect(() => {
    if (!form.adapter) {
      setCatalog(undefined)
      setCatalogError(undefined)
      setCatalogLoading(false)
      return
    }

    const controller = new AbortController()
    let cancelled = false
    setCatalog(undefined)
    setCatalogError(undefined)
    setCatalogLoading(true)

    void getPanelHubClient()
      .routing.catalog({ adapterId: form.adapter }, { signal: controller.signal })
      .then((next) => {
        if (!cancelled) setCatalog(next)
      })
      .catch((cause: unknown) => {
        if (cancelled || controller.signal.aborted) return
        setCatalogError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [form.adapter])

  const validation = useMemo(() => validateRoutingForm(form), [form])
  const changed = routingFormChanged(form, saved)
  const hasWorkspace = Boolean(workspace?.adapter || workspace?.provider || workspace?.model)
  const scoped = current.scopes.filter((scope) => scope.scopeType !== 'workspace')

  const adapters = useMemo(() => adapterOptions(harnesses, form.adapter), [harnesses, form.adapter])

  const providers = useMemo<PanelModelProvider[]>(() => {
    const loaded = catalog?.providers ?? []
    if (!form.provider || loaded.some((provider) => provider.id === form.provider)) {
      return loaded
    }
    return [...loaded, { id: form.provider, name: form.provider, models: [] }]
  }, [catalog, form.provider])

  const models = useMemo<PanelModel[]>(() => {
    const loaded = providers.find((provider) => provider.id === form.provider)?.models ?? []
    if (!form.model || loaded.some((model) => model.id === form.model)) return loaded
    return [
      ...loaded,
      {
        id: form.model,
        name: form.model,
        providerID: form.provider,
        enabled: true,
      },
    ]
  }, [providers, form.model, form.provider])

  const update = (patch: Partial<RoutingFormState>) => {
    setForm((state) => ({ ...state, ...patch }))
    setAttempted(false)
    setError(undefined)
  }

  const chooseAdapter = (value: string) => {
    update({ adapter: value, provider: '', model: '' })
    setCatalog(undefined)
    setCatalogError(undefined)
  }

  const apply = (next: PanelRoutingControl) => {
    setCurrent(next)
    setForm(toRoutingForm(next))
    setAttempted(false)
    onChanged()
  }

  const save = async () => {
    setPending('save')
    setError(undefined)
    try {
      const response = await getPanelHubClient().routing.update(
        fromRoutingForm(form, current.workspace || undefined)
      )
      apply(response)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const clearWorkspace = async () => {
    setPending('workspace')
    setError(undefined)
    try {
      const response = await getPanelHubClient().routing.update(
        fromRoutingForm({ adapter: '', provider: '', model: '' }, current.workspace || undefined)
      )
      apply(response)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const clearScope = async (scope: PanelRoutingScope) => {
    const key = `${scope.scopeType}:${scope.scopeId}`
    setPending(key)
    setError(undefined)
    try {
      const response = await getPanelHubClient().routing.update({
        ...clearRoutingUpdate(scope),
        ...(current.workspace ? { workspace: current.workspace } : {}),
      })
      apply(response)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const submit = () => {
    setAttempted(true)
    if (!validation.ok) return
    void save()
  }

  const fieldError = (field: RoutingField) =>
    attempted && !validation.ok && validation.field === field ? validation.message : undefined

  const description = 'Default adapter, provider, and model for orchestrated runs'
  const badge = (
    <StatusBadge tone={hasWorkspace ? 'success' : 'neutral'}>
      {hasWorkspace ? 'Default set' : 'Inherited'}
    </StatusBadge>
  )
  const warning = current.warning ? (
    <Notice tone="warning" title="Engine routing is unavailable">
      {redact(current.warning)}
    </Notice>
  ) : null
  const body = (
    <>
      <Text variant="caption" tone="muted">
        Routing resolves from the most specific layer: step config, step default, pipeline,
        agent/router, package, Space or Project, workspace, then the harness default. These controls
        manage the workspace layer; scoped overrides stay read-only here.
      </Text>
      {current.workspace ? (
        <Text variant="caption" tone="muted" className="truncate" title={current.workspace}>
          Workspace:{' '}
          <Text as="span" variant="inherit" font="mono">
            {current.workspace}
          </Text>
        </Text>
      ) : null}

      <div className="space-y-2 pt-2">
        <Field label="Adapter" error={fieldError('adapter')}>
          {adapters.length === 0 ? (
            <Text variant="caption" tone="muted">
              No paired adapters yet. Pair an adapter before setting a workspace default.
            </Text>
          ) : (
            <Select value={form.adapter} onValueChange={chooseAdapter}>
              <SelectTrigger className="w-full" aria-invalid={Boolean(fieldError('adapter'))}>
                <SelectValue placeholder="Inherit the harness adapter" />
              </SelectTrigger>
              <SelectContent>
                {adapters.map((adapter) => (
                  <SelectItem key={adapter.kind} value={adapter.kind} disabled={!adapter.online}>
                    {adapter.label}
                    {adapter.online ? '' : ' (offline)'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Text variant="micro" tone="muted">
            Only an online adapter of this kind can list providers and models.
          </Text>
        </Field>

        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Provider" error={fieldError('provider')}>
            <Select
              value={form.provider}
              onValueChange={(value) => update({ provider: value, model: '' })}
              disabled={catalogLoading || !form.adapter}
            >
              <SelectTrigger className="w-full" aria-invalid={Boolean(fieldError('provider'))}>
                <SelectValue
                  placeholder={
                    !form.adapter
                      ? 'Choose an adapter first'
                      : catalogLoading
                        ? 'Loading providers…'
                        : 'Inherit the provider'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {providers.map((provider) => (
                  <SelectItem key={provider.id} value={provider.id}>
                    {provider.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Model" error={fieldError('model')}>
            <Select
              value={form.model}
              onValueChange={(value) => update({ model: value })}
              disabled={catalogLoading || !form.provider}
            >
              <SelectTrigger className="w-full" aria-invalid={Boolean(fieldError('model'))}>
                <SelectValue
                  placeholder={
                    !form.provider
                      ? 'Choose a provider first'
                      : catalogLoading
                        ? 'Loading models…'
                        : 'Inherit the model'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {models.map((model) => (
                  <SelectItem key={model.id} value={model.id} disabled={!model.enabled}>
                    {model.name}
                    {model.enabled ? '' : ' (unavailable)'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        {catalogLoading ? (
          <Text variant="caption" tone="muted" className="flex items-center gap-1.5">
            <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            Loading the adapter catalog…
          </Text>
        ) : null}
        {catalogError ? <Notice tone="warning">{redact(catalogError)}</Notice> : null}
        {catalog?.warning ? <Notice tone="warning">{redact(catalog.warning)}</Notice> : null}
        {catalog && !catalogLoading && !catalog.warning && providers.length === 0 ? (
          <Text variant="caption" tone="muted">
            This adapter reported no providers. Check its harness configuration or choose another
            adapter.
          </Text>
        ) : null}
      </div>

      {attempted && !validation.ok ? <Notice tone="danger">{validation.message}</Notice> : null}
      {error ? <Notice tone="danger">{redact(error)}</Notice> : null}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Text variant="caption" tone="muted">
          {changed ? 'Unsaved changes.' : 'Saved.'}
        </Text>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void clearWorkspace()}
            disabled={pending !== undefined || !hasWorkspace}
          >
            Clear workspace defaults
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={submit}
            disabled={pending !== undefined || !changed}
          >
            {pending === 'save' ? (
              <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            Save
          </Button>
        </div>
      </div>

      <div className="border-t pt-3">
        <div className="flex items-center justify-between gap-2">
          <Text variant="caption" weight="medium">
            Scoped overrides
          </Text>
          <Text as="span" variant="micro" tone="muted">
            {scoped.length}
          </Text>
        </div>
        {scoped.length === 0 ? (
          <Text variant="caption" tone="muted" className="pt-1">
            No package, pipeline, step, Space, or Project overrides. Set those with the CLI or Lab.
          </Text>
        ) : (
          <List plain className="space-y-1 pt-2">
            {scoped.map((scope) => {
              const key = `${scope.scopeType}:${scope.scopeId}`
              return (
                <ListItem
                  key={key}
                  className="flex items-center justify-between gap-2 rounded-popover border px-2 py-1.5"
                >
                  <div className="min-w-0">
                    <Text variant="caption" weight="medium" className="truncate">
                      {routingScopeLabel(scope)}
                    </Text>
                    <Text variant="micro" tone="muted" className="truncate">
                      {routingSelectionLabel(scope)}
                    </Text>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void clearScope(scope)}
                    disabled={pending !== undefined}
                    aria-label={`Clear ${routingScopeLabel(scope)}`}
                  >
                    {pending === key ? (
                      <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <TrashIcon className="size-3.5" aria-hidden="true" />
                    )}
                  </Button>
                </ListItem>
              )
            })}
          </List>
        )}
      </div>
    </>
  )

  if (embedded) {
    return (
      <div
        className="mt-2 space-y-2 border-t border-border pt-3"
        role="group"
        aria-label="Engine routing"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <PlugsConnectedIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <Heading level={3} variant="body" className="leading-snug font-medium">
                Engine routing
              </Heading>
              <Text variant="caption" tone="muted" className="mt-0.5">
                {description}
              </Text>
            </div>
          </div>
          {badge}
        </div>
        {warning}
        <div className="space-y-1">{body}</div>
      </div>
    )
  }

  return (
    <SectionCard
      as="section"
      title="Engine routing"
      description={description}
      icon={<PlugsConnectedIcon className="size-4" aria-hidden="true" />}
      action={badge}
      notice={warning ? <div className="px-4 pt-3">{warning}</div> : null}
    >
      <div className="space-y-1">{body}</div>
    </SectionCard>
  )
}

type AdapterOption = {
  kind: string
  online: boolean
  label: string
}

/**
 * One selectable entry per harness kind. A saved kind stays visible when its
 * adapter is offline so the operator can still see and clear it.
 */
function adapterOptions(harnesses: PanelHarness[], selected: string): AdapterOption[] {
  const options = new Map<string, AdapterOption>()
  for (const harness of harnesses) {
    if (harness.forgottenAt) continue
    // Only online kinds are selectable; a saved kind stays visible while its
    // adapter is offline so the operator can see and clear it.
    if (!harness.online && harness.kind !== selected) continue
    const existing = options.get(harness.kind)
    if (!existing) {
      options.set(harness.kind, {
        kind: harness.kind,
        online: harness.online,
        label: `${harness.label} · ${harness.kind}`,
      })
      continue
    }
    if (!existing.online && harness.online) {
      options.set(harness.kind, { ...existing, online: true })
    }
  }
  if (selected && !options.has(selected)) {
    options.set(selected, { kind: selected, online: false, label: selected })
  }
  return [...options.values()]
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <Label variant="caption" className="grid gap-1 leading-4">
      {label}
      {children}
      {error ? (
        <Text as="span" variant="micro" weight="normal" className="text-red-700 dark:text-red-300">
          {error}
        </Text>
      ) : null}
    </Label>
  )
}
