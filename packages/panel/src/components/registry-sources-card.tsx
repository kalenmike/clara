import { useCallback, useEffect, useState } from 'react'
import {
  StackIcon,
  PencilIcon,
  PlusIcon,
  ArrowsClockwiseIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type {
  PanelRegistrySource,
  PanelRegistrySourceInput,
  PanelRegistrySources,
} from '@clara/shared-types'
import { formatTimestamp } from '../lib/format.ts'
import { usePeek } from '../lib/peek-context.tsx'
import {
  addRegistrySource,
  canDisableRegistrySource,
  canRemoveRegistrySource,
  checkRegistrySource,
  deleteRegistrySource,
  fetchRegistrySources,
  isOfficialRegistrySource,
  registrySourceStatusLabel,
  registrySourceStatusTone,
  replaceRegistrySource,
  updateRegistrySource,
} from '../lib/registry.ts'
import { ConfirmDialog } from '@clara/ui/patterns/confirm-dialog'
import { RegistrySourceDialog } from './registry-source-dialog.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'

export function RegistrySourcesCard({ onChanged }: { onChanged: () => void }) {
  const { redact } = usePeek()
  const [sources, setSources] = useState<PanelRegistrySources>()
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState<string>()
  const [error, setError] = useState<string>()
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<PanelRegistrySource>()
  const [removing, setRemoving] = useState<PanelRegistrySource>()

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    setError(undefined)
    try {
      setSources(await fetchRegistrySources({ refresh }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const check = async (source: PanelRegistrySource) => {
    setPending(`check:${source.id}`)
    setError(undefined)
    try {
      const next = await checkRegistrySource(source.id)
      setSources((current) => replaceRegistrySource(current, next))
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const toggle = async (source: PanelRegistrySource) => {
    if (isOfficialRegistrySource(source.id) && source.enabled) return
    setPending(`toggle:${source.id}`)
    setError(undefined)
    try {
      setSources(await updateRegistrySource(source.id, { enabled: !source.enabled }))
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const create = async (input: PanelRegistrySourceInput) => {
    setSources(await addRegistrySource(input))
    onChanged()
  }

  const edit = async (input: PanelRegistrySourceInput) => {
    if (!editing) return
    setSources(
      await updateRegistrySource(editing.id, {
        url: input.url,
        priority: input.priority,
        trusted: input.trusted,
        enabled: input.enabled,
      })
    )
    onChanged()
  }

  const remove = async (source: PanelRegistrySource) => {
    setPending(`remove:${source.id}`)
    setError(undefined)
    try {
      setSources(await deleteRegistrySource(source.id))
      setRemoving(undefined)
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const list = sources?.sources ?? []

  return (
    <SectionCard
      as="section"
      title="Registry sources"
      description="Verified adapter and theme sources, ordered by priority"
      icon={<StackIcon className="size-4" aria-hidden="true" />}
      action={
        <StatusBadge tone={list.length > 0 ? 'info' : 'neutral'}>{list.length} sources</StatusBadge>
      }
    >
      <div className="space-y-1">
        {error ? <Notice tone="danger">{redact(error)}</Notice> : null}
        {sources?.error ? <Notice tone="warning">{redact(sources.error)}</Notice> : null}
        <p className="text-muted-foreground text-[11px]">
          The hub fetches and verifies each source, then serves the selected adapter and theme
          files. The browser never contacts a registry directly. Higher priority wins when two
          sources publish the same package; only a trusted source may shadow the clara provider.
        </p>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button type="button" variant="outline" size="xs" onClick={() => setCreateOpen(true)}>
            <PlusIcon className="size-3" aria-hidden="true" />
            Add source
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void load(true)}
            disabled={loading}
            aria-busy={loading}
          >
            <ArrowsClockwiseIcon
              className={`size-3 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loading ? 'Checking…' : 'Check all'}
          </Button>
          <span role="status" aria-live="polite" className="text-muted-foreground text-[10px]">
            {loading
              ? 'Reading every registry source.'
              : sources
                ? `Checked ${formatTimestamp(sources.checkedAt)}.`
                : undefined}
          </span>
        </div>

        {list.length === 0 && !loading ? (
          <EmptyState>
            No registry source is configured. Add one to install adapters and themes.
          </EmptyState>
        ) : (
          <div className="space-y-2 pt-1">
            {list.map((source) => {
              const official = isOfficialRegistrySource(source.id)
              return (
                <div
                  key={source.id}
                  className="rounded-md border border-border px-2.5 py-2 text-[11px]"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {source.id}
                    </span>
                    <StatusBadge tone={registrySourceStatusTone(source.status)}>
                      {registrySourceStatusLabel(source.status)}
                    </StatusBadge>
                    {official ? <StatusBadge tone="info">hosted</StatusBadge> : null}
                    {source.trusted ? (
                      <StatusBadge tone="success">trusted</StatusBadge>
                    ) : (
                      <StatusBadge>untrusted</StatusBadge>
                    )}
                    {source.enabled ? (
                      <StatusBadge tone="neutral">enabled</StatusBadge>
                    ) : (
                      <StatusBadge tone="warning">disabled</StatusBadge>
                    )}
                    <StatusBadge tone={source.signed ? 'success' : 'neutral'}>
                      {source.signed ? 'signed' : 'unsigned'}
                    </StatusBadge>
                    {source.verified ? <StatusBadge tone="success">verified</StatusBadge> : null}
                    <span className="text-muted-foreground">priority {source.priority}</span>
                  </div>

                  <div className="mt-1 break-all font-mono text-[10px] text-muted-foreground">
                    {redact(source.url)}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                    <span>{countsLabel(source)}</span>
                    {source.checkedAt ? (
                      <span>checked {formatTimestamp(source.checkedAt)}</span>
                    ) : null}
                    {source.fromCache ? <span>from cache</span> : null}
                    {source.stale ? (
                      <span className="text-amber-700 dark:text-amber-300">stale</span>
                    ) : null}
                    {source.publicKeyConfigured ? <span>signing key configured</span> : null}
                  </div>

                  {source.errors.length > 0 ? (
                    <ul className="mt-1 space-y-0.5 text-[10px] text-red-700 dark:text-red-300">
                      {source.errors.map((message) => (
                        <li key={message}>{redact(message)}</li>
                      ))}
                    </ul>
                  ) : null}

                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void check(source)}
                      disabled={pending !== undefined || !source.enabled}
                    >
                      <ArrowsClockwiseIcon
                        className={`size-3 ${pending === `check:${source.id}` ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      {pending === `check:${source.id}` ? 'Checking…' : 'Check'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setEditing(source)}
                      disabled={pending !== undefined}
                    >
                      <PencilIcon className="size-3" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void toggle(source)}
                      disabled={
                        pending !== undefined ||
                        !canDisableRegistrySource(source) ||
                        (official && source.enabled)
                      }
                      title={official ? 'The official source always stays enabled.' : undefined}
                    >
                      {source.enabled ? 'Disable' : 'Enable'}
                    </Button>
                    {canRemoveRegistrySource(source) ? (
                      <Button
                        type="button"
                        variant="destructive"
                        size="xs"
                        onClick={() => setRemoving(source)}
                        disabled={pending !== undefined}
                      >
                        <TrashIcon className="size-3" aria-hidden="true" />
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <p className="text-muted-foreground pt-1 text-[10px]">
          The official hosted source cannot be removed or disabled, but its priority can change. A
          local `dev` source from `pnpm dev:registry` usually has priority 1000 so it wins while you
          test.
        </p>
      </div>

      <RegistrySourceDialog
        open={createOpen}
        mode="create"
        onOpenChange={setCreateOpen}
        onSubmit={create}
      />
      <RegistrySourceDialog
        open={editing !== undefined}
        mode="edit"
        {...(editing ? { source: editing } : {})}
        onOpenChange={(open) => {
          if (!open) setEditing(undefined)
        }}
        onSubmit={edit}
      />
      <ConfirmDialog
        open={removing !== undefined}
        title={removing ? `Remove the "${removing.id}" registry source?` : ''}
        description="The hub stops reading this source. Adapters already installed from it stay installed, but they cannot update until you add it again."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={removing !== undefined && pending === `remove:${removing.id}`}
        danger
        onOpenChange={(open) => {
          if (!open) setRemoving(undefined)
        }}
        onConfirm={() => {
          if (removing) void remove(removing)
        }}
      />
    </SectionCard>
  )
}

function countsLabel(source: PanelRegistrySource): string {
  if (!source.counts) return 'counts unavailable'
  const { packages, providers, themes } = source.counts
  return `${packages} package${packages === 1 ? '' : 's'} · ${providers} provider${
    providers === 1 ? '' : 's'
  } · ${themes} theme${themes === 1 ? '' : 's'}`
}
