import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { KanbanIcon, CircleNotchIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import type {
  PanelCasesCatalog,
  PanelCasesCatalogModel,
  PanelCasesCatalogProvider,
  PanelCasesControl,
  PanelCasesMutationResponse,
  PanelCasesUpdate,
  PanelHarness,
} from '@clara/shared-types'
import {
  casesFormChanged,
  casesTargetLabel,
  fromCasesForm,
  toCasesForm,
  validateCasesForm,
  type CasesField,
  type CasesFormState,
} from '../lib/case-settings.ts'
import { getPanel, postPanel } from '../lib/panel-api.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { Badge, CardBody, PanelCard, Notice, Toggle, type ToggleState } from './primitives.tsx'

/**
 * Hub-owned Case management. The card edits one shared setting; the hub pauses
 * summaries on a failed target rather than falling back, so the warning is part
 * of the control.
 */
export function CaseSettingsCard({
  cases,
  harnesses,
  onChanged,
}: {
  cases: PanelCasesControl
  harnesses: PanelHarness[]
  onChanged: () => void
}) {
  const [form, setForm] = useState<CasesFormState>(() => toCasesForm(cases))
  const [pending, setPending] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [error, setError] = useState<string>()
  const [catalog, setCatalog] = useState<PanelCasesCatalog>()
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState<string>()
  const { redact } = usePeek()

  const {
    enabled: serverEnabled,
    target: serverTarget,
    adapterId: serverAdapterId,
    provider: serverProvider,
    model: serverModel,
    userTurnThreshold: serverUserTurns,
    assistantMessageInterval: serverAssistantInterval,
    minSummaryIntervalMs: serverMinInterval,
  } = cases

  // Rebuild only when the saved values change, so the five-second snapshot poll
  // does not overwrite an in-progress edit.
  const serverForm = useMemo<CasesFormState>(
    () => ({
      enabled: serverEnabled,
      target: serverTarget,
      adapterId: serverAdapterId,
      provider: serverProvider,
      model: serverModel,
      userTurnThreshold: String(serverUserTurns),
      assistantMessageInterval: String(serverAssistantInterval),
      minSummaryIntervalMs:
        serverMinInterval && serverMinInterval > 0
          ? String(Math.round(serverMinInterval / 1_000))
          : '',
    }),
    [
      serverEnabled,
      serverTarget,
      serverAdapterId,
      serverProvider,
      serverModel,
      serverUserTurns,
      serverAssistantInterval,
      serverMinInterval,
    ]
  )

  useEffect(() => {
    setForm(serverForm)
  }, [serverForm])

  // Load the provider/model catalog only while enabled settings name an adapter.
  useEffect(() => {
    if (!form.enabled || form.target !== 'fixed' || !form.adapterId) {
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

    void getPanel<PanelCasesCatalog>(
      `/panel/api/v1/cases/catalog?adapterId=${encodeURIComponent(form.adapterId)}`,
      { signal: controller.signal }
    )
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
  }, [form.enabled, form.target, form.adapterId])

  const validation = useMemo(
    () => (form.enabled ? validateCasesForm(form) : { ok: true as const }),
    [form]
  )
  const changed = casesFormChanged(form, serverForm)
  const adapters = useMemo(() => harnesses.filter((harness) => !harness.forgottenAt), [harnesses])
  const selectedAdapter = useMemo(
    () =>
      adapters.find(
        (harness) =>
          harness.adapterId === form.adapterId ||
          harness.harnessId === form.adapterId ||
          harness.id === form.adapterId
      ),
    [adapters, form.adapterId]
  )
  const selectedAdapterValue = selectedAdapter ? adapterKey(selectedAdapter) : form.adapterId

  const providers = useMemo<PanelCasesCatalogProvider[]>(() => {
    const loaded = catalog?.providers ?? []
    if (!form.provider || loaded.some((provider) => provider.id === form.provider)) {
      return loaded
    }
    return [...loaded, { id: form.provider, name: form.provider, models: [] }]
  }, [catalog, form.provider])

  const models = useMemo<PanelCasesCatalogModel[]>(() => {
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

  const update = (patch: Partial<CasesFormState>) => {
    setForm((current) => ({ ...current, ...patch }))
    setAttempted(false)
    setError(undefined)
  }

  const chooseAdapter = (value: string) => {
    update({ adapterId: value, provider: '', model: '' })
    setCatalog(undefined)
    setCatalogError(undefined)
  }

  const save = async (patch?: PanelCasesUpdate) => {
    setPending(true)
    setError(undefined)
    try {
      const response = await postPanel<PanelCasesMutationResponse>(
        '/panel/api/v1/cases',
        patch ?? fromCasesForm(form)
      )
      setForm(toCasesForm(response.cases))
      setAttempted(false)
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(false)
    }
  }

  const submit = () => {
    setAttempted(true)
    if (!validation.ok) return
    // Hidden settings are not part of turning the feature off, so keep the
    // saved target and thresholds intact and only save the switch.
    void save(form.enabled ? undefined : { enabled: false })
  }

  const toggleState: ToggleState = pending ? 'pending' : form.enabled ? 'on' : 'off'
  const fieldError = (field: CasesField) =>
    attempted && !validation.ok && validation.field === field ? validation.message : undefined

  return (
    <PanelCard
      title="Case management"
      description="Summarize and track each primary thread as a Case"
      icon={<KanbanIcon className="size-4" aria-hidden="true" />}
      action={
        <Badge tone={form.enabled ? 'success' : 'neutral'}>{form.enabled ? 'On' : 'Off'}</Badge>
      }
      control={
        <Toggle
          checked={form.enabled}
          onChange={() => update({ enabled: !form.enabled })}
          label={`Case management: ${form.enabled ? 'on' : 'off'}`}
          state={toggleState}
          disabled={pending}
        />
      }
      notice={
        form.enabled && cases.warning ? (
          <div className="px-4 pt-3">
            <Notice tone="warning" title="Summaries are paused">
              {redact(cases.warning)} Clara will not fall back to the thread&apos;s adapter or
              model, because that would spend tokens you did not choose. Fix the target below and
              save to resume.
            </Notice>
          </div>
        ) : null
      }
    >
      <CardBody>
        <p className="text-xs text-muted-foreground">
          When enabled, Clara keeps a durable Case for each primary thread. Summaries run on a
          hidden automation thread. If the configured target fails, Clara pauses summaries and shows
          a warning here; it never falls back because tokens are spent.
        </p>

        {form.enabled ? (
          <>
            <div className="pt-2">
              <p className="text-[11px] font-medium text-foreground">Summarizer target</p>
              <div
                className="mt-1 grid gap-2 sm:grid-cols-2"
                role="group"
                aria-label="Summarizer target"
              >
                {(['thread', 'fixed'] as const).map((target) => {
                  const selected = form.target === target
                  return (
                    <button
                      key={target}
                      type="button"
                      onClick={() => update({ target })}
                      aria-pressed={selected}
                      className={`rounded-md border px-2.5 py-2 text-left text-xs transition ${
                        selected
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-card hover:border-ring hover:bg-accent'
                      }`}
                    >
                      <span className="block font-medium text-foreground">
                        {casesTargetLabel(target)}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">
                        {target === 'thread'
                          ? "Use each primary thread's adapter and model."
                          : 'Use one paired adapter and provider/model, including a local model.'}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {form.target === 'fixed' ? (
              <div className="space-y-2 pt-2">
                <Field label="Adapter" error={fieldError('adapterId')}>
                  {adapters.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      No paired adapters yet. Pair an adapter before choosing a fixed target.
                    </p>
                  ) : (
                    <Select value={selectedAdapterValue} onValueChange={chooseAdapter}>
                      <SelectTrigger
                        className="w-full"
                        aria-invalid={Boolean(fieldError('adapterId'))}
                      >
                        <SelectValue placeholder="Choose an adapter" />
                      </SelectTrigger>
                      <SelectContent>
                        {adapters.map((harness) => (
                          <SelectItem
                            key={harness.id}
                            value={adapterKey(harness)}
                            disabled={!harness.online}
                          >
                            {adapterLabel(harness)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <p className="text-[10px] text-muted-foreground">
                    Only online adapters can load models. A paired adapter that is offline stays
                    selectable as the saved target once it reconnects.
                  </p>
                </Field>

                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Provider" error={fieldError('provider')}>
                    <Select
                      value={form.provider}
                      onValueChange={(value) => update({ provider: value, model: '' })}
                      disabled={catalogLoading}
                    >
                      <SelectTrigger
                        className="w-full"
                        aria-invalid={Boolean(fieldError('provider'))}
                      >
                        <SelectValue
                          placeholder={catalogLoading ? 'Loading providers…' : 'Choose a provider'}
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
                                : 'Choose a model'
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
                  <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                    Loading the adapter catalog…
                  </p>
                ) : null}
                {catalogError ? <Notice tone="warning">{redact(catalogError)}</Notice> : null}
                {catalog && providers.length === 0 && !catalogLoading ? (
                  <p className="text-[11px] text-muted-foreground">
                    This adapter reported no providers. Check its harness configuration or choose
                    another adapter.
                  </p>
                ) : null}
                <p className="text-[10px] text-muted-foreground">
                  Locally hosted providers are listed alongside remote ones and work without a cloud
                  account.
                </p>
              </div>
            ) : null}

            <div className="grid gap-2 pt-2 sm:grid-cols-3">
              <Field label="User turns" error={fieldError('userTurnThreshold')}>
                <Input
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={form.userTurnThreshold}
                  onChange={(event) => update({ userTurnThreshold: event.target.value })}
                  aria-invalid={Boolean(fieldError('userTurnThreshold'))}
                />
                <p className="text-[10px] text-muted-foreground">Activates a draft Case.</p>
              </Field>
              <Field label="Assistant messages" error={fieldError('assistantMessageInterval')}>
                <Input
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={form.assistantMessageInterval}
                  onChange={(event) => update({ assistantMessageInterval: event.target.value })}
                  aria-invalid={Boolean(fieldError('assistantMessageInterval'))}
                />
                <p className="text-[10px] text-muted-foreground">Between debounced summaries.</p>
              </Field>
              <Field label="Minimum gap (seconds)" error={fieldError('minSummaryIntervalMs')}>
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="No minimum"
                  value={form.minSummaryIntervalMs}
                  onChange={(event) => update({ minSummaryIntervalMs: event.target.value })}
                  aria-invalid={Boolean(fieldError('minSummaryIntervalMs'))}
                />
                <p className="text-[10px] text-muted-foreground">
                  Optional; blank means no minimum.
                </p>
              </Field>
            </div>
          </>
        ) : null}

        {form.enabled || changed || error ? (
          <>
            {attempted && !validation.ok ? (
              <Notice tone="danger">{validation.message}</Notice>
            ) : null}
            {error ? <Notice tone="danger">{redact(error)}</Notice> : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-muted-foreground">
                {changed ? 'Unsaved changes.' : 'Saved.'}
              </p>
              <Button type="button" size="sm" onClick={submit} disabled={pending || !changed}>
                {pending ? (
                  <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                Save
              </Button>
            </div>
          </>
        ) : null}
      </CardBody>
    </PanelCard>
  )
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-[11px] font-medium text-foreground">
      {label}
      {children}
      {error ? (
        <span className="text-[10px] font-normal text-red-700 dark:text-red-300">{error}</span>
      ) : null}
    </label>
  )
}

function adapterKey(harness: PanelHarness): string {
  return harness.adapterId ?? harness.harnessId
}

function adapterLabel(harness: PanelHarness): string {
  return `${harness.label} · ${harness.kind}${harness.online ? '' : ' (offline)'}`
}
