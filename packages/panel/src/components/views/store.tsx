import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowsClockwiseIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Card, CardHeader } from '@clara/ui/components/card'
import { Input } from '@clara/ui/components/input'
import type {
  PanelRegistryCatalog,
  PanelRegistryPackage,
  PanelRegistrySection,
  PanelSnapshot,
} from '@clara/shared-types'
import { formatRelative, formatTimestamp } from '../../lib/format.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import { fetchRegistryCatalog } from '../../lib/registry.ts'
import {
  STORE_FILTERS,
  filterStorePackages,
  packageUpdate,
  storeSectionUpdates,
  type StoreSectionFilter,
} from '../../lib/store.ts'
import { RegistrySourcesCard } from '../registry-sources-card.tsx'
import { View } from '../shell/view.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'

/**
 * A read-only shop window over the hub's verified registry. Installs and
 * updates stay with Harness and the CLI so this view never triggers a change.
 */
export function StoreView({
  snapshot,
  now,
  onChanged,
}: {
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
}) {
  const { redact } = usePeek()
  const [catalog, setCatalog] = useState<PanelRegistryCatalog>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [filter, setFilter] = useState<StoreSectionFilter>('all')
  const [search, setSearch] = useState('')

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    setError(undefined)
    try {
      setCatalog(await fetchRegistryCatalog({ refresh }))
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const packages = useMemo(() => catalog?.packages ?? [], [catalog])
  const updates = useMemo(() => storeSectionUpdates(packages, snapshot), [packages, snapshot])
  const totalUpdates = useMemo(
    () => Object.values(updates).reduce((total, count) => total + count, 0),
    [updates]
  )
  const counts = useMemo(() => {
    const result: Record<StoreSectionFilter, number> = {
      all: packages.length,
      core: 0,
      interfaces: 0,
      adapters: 0,
      plugins: 0,
      themes: 0,
    }
    for (const pkg of packages) result[pkg.section] += 1
    return result
  }, [packages])
  const matching = useMemo(
    () => filterStorePackages(packages, filter, search),
    [packages, filter, search]
  )

  const handleRegistryChanged = useCallback(() => {
    onChanged()
    void load(true)
  }, [load, onChanged])

  return (
    <View
      id="store"
      kicker="Registry"
      title="Store"
      description="A read-only preview of verified registry packages and the versions this hub runs. Installs and updates stay with Harness and the CLI."
      actions={
        <>
          <StatusBadge tone="neutral">{packages.length} packages</StatusBadge>
          <Button
            type="button"
            variant="outline"
            onClick={() => void load(true)}
            disabled={loading}
            aria-busy={loading}
          >
            <ArrowsClockwiseIcon
              className={`size-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? (
          <Notice tone={catalog ? 'warning' : 'danger'}>
            {catalog ? `Showing the last catalog. ${redact(error)}` : redact(error)}
          </Notice>
        ) : null}
        {catalog?.error ? <Notice tone="warning">{redact(catalog.error)}</Notice> : null}

        <Card>
          <CardHeader className="space-y-3">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter packages by section"
            >
              {STORE_FILTERS.map((option) => {
                const selected = filter === option.value
                const updateCount = option.value === 'all' ? totalUpdates : updates[option.value]
                return (
                  <Button
                    key={option.value}
                    type="button"
                    variant="ghost"
                    onClick={() => setFilter(option.value)}
                    aria-pressed={selected}
                    className={`flex h-auto items-center justify-start gap-1.5 rounded-md border px-2 py-1 text-[11px] font-normal whitespace-normal transition active:translate-y-0 ${
                      selected
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:border-ring hover:text-muted-foreground hover:state-hover'
                    }`}
                  >
                    <span>{option.label}</span>
                    <StatusBadge tone="neutral">{counts[option.value]}</StatusBadge>
                    {updateCount > 0 ? (
                      <StatusBadge tone="warning">
                        {updateCount} update{updateCount === 1 ? '' : 's'}
                      </StatusBadge>
                    ) : null}
                  </Button>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="relative min-w-[240px] flex-1 text-[11px]">
                <span className="sr-only">Search packages</span>
                <MagnifyingGlassIcon
                  className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter by name, description, or product id"
                  className="pl-7"
                />
              </label>
              <span role="status" aria-live="polite" className="text-[10px] text-muted-foreground">
                {catalog
                  ? `${matching.length} shown · checked ${formatTimestamp(catalog.checkedAt)}`
                  : 'Reading the verified catalog…'}
              </span>
            </div>
          </CardHeader>

          {matching.length === 0 ? (
            <div className="p-3">
              <EmptyState>
                {loading
                  ? 'Reading the verified registry catalog…'
                  : packages.length === 0
                    ? 'No verified package is available. Check the registry sources below.'
                    : 'No package matches this filter and search.'}
              </EmptyState>
            </div>
          ) : (
            <ul className="divide-y divide-border" aria-label="Registry packages">
              {matching.map((pkg) => (
                <StoreRow
                  key={`${pkg.section}:${pkg.product}:${pkg.registryId}`}
                  pkg={pkg}
                  snapshot={snapshot}
                  now={now}
                  redact={redact}
                />
              ))}
            </ul>
          )}
        </Card>

        <RegistrySourcesCard onChanged={handleRegistryChanged} />
      </div>
    </View>
  )
}

function StoreRow({
  pkg,
  snapshot,
  now,
  redact,
}: {
  pkg: PanelRegistryPackage
  snapshot: PanelSnapshot
  now: number
  redact: (value: string) => string
}) {
  const update = packageUpdate(pkg, snapshot)
  return (
    <li className="px-3 py-2.5 text-[11px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground">{pkg.name}</span>
            <span className="font-mono text-[10px] text-muted-foreground">{pkg.product}</span>
            <StatusBadge tone="info">{sectionLabel(pkg.section)}</StatusBadge>
            {pkg.signed ? (
              <StatusBadge tone="success">signed</StatusBadge>
            ) : (
              <StatusBadge tone="danger">unsigned</StatusBadge>
            )}
            {pkg.stale ? <StatusBadge tone="warning">cached</StatusBadge> : null}
          </div>

          {pkg.description ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">{redact(pkg.description)}</p>
          ) : null}

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
            <span>
              source <span className="font-mono text-foreground">{pkg.registryId}</span>
            </span>
            {pkg.provider ? (
              <span>
                provider <span className="font-mono text-foreground">{pkg.provider}</span>
              </span>
            ) : null}
            {pkg.sourceCount > 1 ? <span>{pkg.sourceCount} sources</span> : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1 text-[10px] text-muted-foreground">
          <span>
            latest <span className="font-mono text-foreground">v{pkg.latestVersion}</span> ·{' '}
            {formatRelative(pkg.publishedAt, now)}
          </span>
          <span className="flex items-center gap-1.5">
            current{' '}
            <span className="font-mono text-foreground">
              {update.current ? `v${update.current}` : '—'}
            </span>
            {update.available ? <StatusBadge tone="warning">Update</StatusBadge> : null}
          </span>
        </div>
      </div>
    </li>
  )
}

function sectionLabel(section: PanelRegistrySection): string {
  return STORE_FILTERS.find((option) => option.value === section)?.label ?? section
}
