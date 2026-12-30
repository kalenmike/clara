import { useMemo, useState } from 'react'
import { ListChecksIcon, ArrowsClockwiseIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Card, CardHeader } from '@clara/ui/components/card'
import { Input } from '@clara/ui/components/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import type { PanelThread, PanelThreadHarness, PanelThreadsResponse } from '@clara/shared-types'
import { usePeek } from '../../lib/peek-context.tsx'
import { usePanelThreads } from '../../lib/use-panel-threads.ts'
import { ListSkeleton } from '../list-skeleton.tsx'
import { ThreadMonitorTable } from '../thread-monitor-table.tsx'
import { View } from '../shell/view.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Toggle } from '../panel-widgets.tsx'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'

export function ThreadsView({ active, now }: { active: boolean; now: number }) {
  const { redact } = usePeek()
  const [search, setSearch] = useState('')
  const [harnessID, setHarnessID] = useState('all')
  const [runningOnly, setRunningOnly] = useState(false)
  const [includeArchived, setIncludeArchived] = useState(false)
  const { data, error, loading, refreshing, refresh } = usePanelThreads({
    enabled: active,
    ...(harnessID === 'all' ? {} : { harnessID }),
    runningOnly,
    includeArchived,
  })

  const threads = useMemo(() => filterThreads(data?.threads ?? [], search), [data, search])
  const running = data?.threads.filter((thread) => thread.state === 'running').length ?? 0
  const online = data?.harnesses.filter((harness) => harness.online).length ?? 0

  return (
    <View
      id="threads"
      kicker="Agents"
      title="Threads"
      description="Live and recently idle threads across every paired harness. Use this to find runaway or forgotten work."
      actions={
        <>
          {data ? (
            <Text as="span" variant="caption" tone="muted">
              {running} running · {online}/{data.harnesses.length} harnesses online
            </Text>
          ) : null}
          <Button type="button" variant="outline" onClick={refresh} disabled={!active}>
            <ArrowsClockwiseIcon
              className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="panel-button-label">{refreshing ? 'Refreshing' : 'Refresh'}</span>
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? (
          <Notice tone={data ? 'warning' : 'danger'}>
            {data ? `Showing the last result. ${redact(error)}` : redact(error)}
          </Notice>
        ) : null}

        {data ? (
          <HarnessSummary harnesses={data.harnesses} />
        ) : loading ? (
          <ListSkeleton
            label="Loading harnesses"
            rows={2}
            rowClassName="h-20 rounded-popover"
            className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
          />
        ) : null}

        <Card>
          <CardHeader className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
              <Label
                variant="caption"
                className="relative block min-w-[13.75rem] flex-1 leading-4 font-normal"
              >
                <span className="sr-only">Search threads</span>
                <MagnifyingGlassIcon
                  className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter by title, agent, directory, ID, or harness"
                  className="pl-7"
                />
              </Label>
              <Label variant="caption" className="inline-block leading-4 font-normal">
                <span className="sr-only">Filter by harness</span>
                <Select value={harnessID} onValueChange={setHarnessID}>
                  <SelectTrigger className="w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All harnesses</SelectItem>
                    {(data?.harnesses ?? []).map((harness) => (
                      <SelectItem key={harness.harnessID} value={harness.harnessID}>
                        {harness.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Label>
              <Label
                variant="caption"
                className="flex items-center gap-2 leading-4 font-normal text-foreground"
              >
                <Toggle
                  checked={runningOnly}
                  onChange={() => setRunningOnly((value) => !value)}
                  label="Show running threads only"
                />
                Running only
              </Label>
              <Label
                variant="caption"
                className="flex items-center gap-2 leading-4 font-normal text-foreground"
              >
                <Toggle
                  checked={includeArchived}
                  onChange={() => setIncludeArchived((value) => !value)}
                  label="Include archived threads"
                />
                Show archived
              </Label>
            </div>
            <Text as="div" variant="caption" tone="muted" className="flex items-center gap-2">
              <ListChecksIcon className="size-3.5" aria-hidden="true" />
              {data ? `${threads.length} shown${data.truncated ? ' · capped' : ''}` : 'Loading'}
            </Text>
          </CardHeader>

          {!data && loading ? (
            <ListSkeleton
              label="Loading threads"
              rows={6}
              rowClassName="h-11"
              className="space-y-2 px-(--card-spacing)"
            />
          ) : (
            <ThreadMonitorTable
              threads={threads}
              now={now}
              empty={emptyMessage(data, Boolean(search), harnessID !== 'all')}
            />
          )}
        </Card>
      </div>
    </View>
  )
}

function HarnessSummary({ harnesses }: { harnesses: PanelThreadHarness[] }) {
  const { redact } = usePeek()
  // The table below explains an empty list.
  if (harnesses.length === 0) return null

  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {harnesses.map((harness) => {
        const tone = !harness.online ? 'danger' : harness.ok ? 'success' : 'warning'
        return (
          <Card key={harness.harnessID} className="px-3 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Text as="span" variant="caption" weight="semibold" className="truncate">
                    {harness.label}
                  </Text>
                </div>
                <Text as="div" variant="micro" font="mono" tone="muted">
                  {harness.kind}
                </Text>
              </div>
              <StatusBadge tone={tone}>
                {!harness.online
                  ? 'offline'
                  : harness.ok
                    ? 'online'
                    : harness.code === 'disabled'
                      ? 'disabled'
                      : 'partial'}
              </StatusBadge>
            </div>
            <Text
              as="div"
              variant="caption"
              className="mt-1.5 flex items-center gap-3 text-foreground"
            >
              <span>{harness.threadCount} threads</span>
              <span>{harness.runningCount} running</span>
            </Text>
            {harness.message ? (
              <Text variant="micro" tone="muted" className="mt-1">
                {redact(harness.message)}
              </Text>
            ) : null}
          </Card>
        )
      })}
    </div>
  )
}

function filterThreads(threads: PanelThread[], search: string): PanelThread[] {
  const text = search.trim().toLowerCase()
  if (!text) return threads
  return threads.filter((thread) =>
    [
      thread.title,
      thread.agent,
      thread.id,
      thread.directory,
      thread.model,
      thread.harnessLabel,
      thread.harnessKind,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(text)
  )
}

function emptyMessage(
  data: PanelThreadsResponse | undefined,
  hasSearch: boolean,
  harnessFiltered: boolean
): string {
  if (!data) return 'Threads could not be loaded.'
  if (data.harnesses.length === 0) return 'No harness is paired. Add one from Harness.'
  if (data.harnesses.every((harness) => harness.code === 'disabled')) {
    return 'Harness access is disabled. Enable it from Harness, then refresh.'
  }
  if (!data.harnesses.some((harness) => harness.online)) {
    return 'No paired harness is online. Start an adapter and refresh.'
  }
  if (hasSearch || harnessFiltered || data.threads.length === 0) {
    return 'No threads match these filters.'
  }
  return 'No threads were reported by the paired harnesses.'
}
