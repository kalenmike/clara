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
import { ListSkeleton } from '../list-skeleton.tsx'
import { RegistrySourcesCard } from '../registry-sources-card.tsx'
import { View } from '../shell/view.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Label } from '@clara/ui/components/label'
import { List, ListItem, Text } from '@clara/ui/components/typography'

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
                    size="xs"
                    onClick={() => setFilter(option.value)}
                    aria-pressed={selected}
                    className={`flex h-auto items-center justify-start gap-1.5 rounded-control border px-2 py-1 font-normal whitespace-normal transition active:translate-y-0 ${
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
              <Label
                variant="caption"
                className="relative block min-w-[15rem] flex-1 leading-4 font-normal"
              >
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
              </Label>
              <Text as="span" role="status" aria-live="polite" variant="micro" tone="muted">
                {catalog
                  ? `${matching.length} shown · checked ${formatTimestamp(catalog.checkedAt)}`
                  : null}
              </Text>
            </div>
          </CardHeader>

          {!catalog && !error ? (
            <ListSkeleton
              label="Loading packages"
              rows={5}
              rowClassName="h-16"
              className="space-y-2 px-3"
            />
          ) : matching.length === 0 ? (
            <div className="p-3">
              <EmptyState>
                {packages.length === 0
                  ? 'No verified package is available. Check the registry sources below.'
                  : 'No package matches this filter and search.'}
              </EmptyState>
            </div>
          ) : (
            <List plain className="divide-y divide-border" aria-label="Registry packages">
              {matching.map((pkg) => (
                <StoreRow
                  key={`${pkg.section}:${pkg.product}:${pkg.registryId}`}
                  pkg={pkg}
                  snapshot={snapshot}
                  now={now}
                  redact={redact}
                />
              ))}
            </List>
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
    <ListItem className="px-3 py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Text as="span" variant="caption" weight="semibold">
              {pkg.name}
            </Text>
            <Text as="span" variant="micro" font="mono" tone="muted">
              {pkg.product}
            </Text>
            <StatusBadge tone="info">{sectionLabel(pkg.section)}</StatusBadge>
            {pkg.signed ? (
              <StatusBadge tone="success">signed</StatusBadge>
            ) : (
              <StatusBadge tone="danger">unsigned</StatusBadge>
            )}
            {pkg.stale ? <StatusBadge tone="warning">cached</StatusBadge> : null}
          </div>

          {pkg.description ? (
            <Text variant="caption" tone="muted" className="mt-0.5">
              {redact(pkg.description)}
            </Text>
          ) : null}

          <Text
            as="div"
            variant="micro"
            tone="muted"
            className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1"
          >
            <span>
              source{' '}
              <Text as="span" variant="inherit" font="mono" className="text-foreground">
                {pkg.registryId}
              </Text>
            </span>
            {pkg.provider ? (
              <span>
                provider{' '}
                <Text as="span" variant="inherit" font="mono" className="text-foreground">
                  {pkg.provider}
                </Text>
              </span>
            ) : null}
            {pkg.sourceCount > 1 ? <span>{pkg.sourceCount} sources</span> : null}
          </Text>
        </div>

        <Text
          as="div"
          variant="micro"
          tone="muted"
          className="flex shrink-0 flex-col items-end gap-1"
        >
          <span>
            latest{' '}
            <Text as="span" variant="inherit" font="mono" className="text-foreground">
              v{pkg.latestVersion}
            </Text>{' '}
            · {formatRelative(pkg.publishedAt, now)}
          </span>
          <span className="flex items-center gap-1.5">
            current{' '}
            <Text as="span" variant="inherit" font="mono" className="text-foreground">
              {update.current ? `v${update.current}` : '—'}
            </Text>
            {update.available ? <StatusBadge tone="warning">Update</StatusBadge> : null}
          </span>
        </Text>
      </div>
    </ListItem>
  )
}

function sectionLabel(section: PanelRegistrySection): string {
  return STORE_FILTERS.find((option) => option.value === section)?.label ?? section
}
