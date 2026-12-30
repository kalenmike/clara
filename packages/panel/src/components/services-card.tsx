import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowSquareOutIcon,
  ArrowsClockwiseIcon,
  CircleNotchIcon,
  PlayIcon,
  StackIcon,
  StopIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { ClaraServiceLogsResponse, ClaraServiceSnapshot } from '@clara/api-contract'
import { formatDuration } from '../lib/format.ts'
import { usePeek } from '../lib/peek-context.tsx'
import {
  fetchServiceLogs,
  serviceDesiredMismatch,
  serviceLabel,
  serviceOpenUrl,
  serviceProtocolLabel,
  serviceRows,
  serviceStateLabel,
  serviceStateTone,
  serviceVersionLabel,
  type ServiceName,
} from '../lib/services.ts'
import { useServices } from '../lib/use-services.ts'
import { ListSkeleton } from './list-skeleton.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'
import {
  DescriptionDetails,
  DescriptionList,
  DescriptionTerm,
  List,
  ListItem,
  Text,
  TextLink,
} from '@clara/ui/components/typography'

const LOG_TAIL = 200

export function ServicesCard({ active, onChanged }: { active: boolean; onChanged: () => void }) {
  const { redact } = usePeek()
  const services = useServices({ active })
  const [logsFor, setLogsFor] = useState<ServiceName>()
  const rows = services.data ? serviceRows(services.data) : []
  const running = rows.filter((service) => service.state === 'running').length

  const runAction = async (
    name: Exclude<ServiceName, 'hub'>,
    action: 'start' | 'stop' | 'restart'
  ) => {
    if (await services.action(name, action)) onChanged()
  }

  return (
    <SectionCard
      as="section"
      title="Services"
      description="The hub service and optional local services on the hub machine"
      icon={<StackIcon className="size-4" aria-hidden="true" />}
      action={
        <span className="inline-flex items-center gap-1.5">
          {services.data ? (
            <Text as="span" variant="caption" tone="muted">
              {running} of {rows.length} running
            </Text>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={services.reload}
            disabled={services.loading}
            aria-busy={services.loading}
          >
            <ArrowsClockwiseIcon
              className={`size-3 ${services.loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </Button>
        </span>
      }
      notice={
        services.error ? (
          <div className="px-4 pt-3">
            <Notice tone="danger">{redact(services.error)}</Notice>
          </div>
        ) : null
      }
    >
      <div className="space-y-1">
        {!services.data ? (
          services.error ? null : (
            <ListSkeleton label="Loading services" rows={6} rowClassName="h-16" />
          )
        ) : (
          <List plain className="divide-y divide-border" aria-label="Hub services">
            {rows.map((service) => (
              <ServiceRow
                key={service.name}
                service={service}
                pending={services.pending}
                logsOpen={logsFor === service.name}
                onToggleLogs={() =>
                  setLogsFor((current) => (current === service.name ? undefined : service.name))
                }
                onAction={(action) =>
                  void runAction(service.name as Exclude<ServiceName, 'hub'>, action)
                }
              />
            ))}
          </List>
        )}
      </div>
    </SectionCard>
  )
}

function ServiceRow({
  service,
  pending,
  logsOpen,
  onToggleLogs,
  onAction,
}: {
  service: ClaraServiceSnapshot
  pending?: string
  logsOpen: boolean
  onToggleLogs: () => void
  onAction: (action: 'start' | 'stop' | 'restart') => void
}) {
  const { redact } = usePeek()
  const busy = pending?.startsWith(`${service.name}:`) === true
  const runningAction = (action: 'start' | 'stop' | 'restart') =>
    pending === `${service.name}:${action}`
  const openUrl = serviceOpenUrl(service)
  const drift =
    service.drift === true ||
    (service.expectedProtocol !== undefined && service.protocol !== service.expectedProtocol)

  return (
    <ListItem className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Text as="span" variant="caption" weight="semibold">
              {serviceLabel(service.name)}
            </Text>
            <StatusBadge tone={serviceStateTone(service.state)}>
              {serviceStateLabel(service.state)}
            </StatusBadge>
            {serviceDesiredMismatch(service) ? (
              <StatusBadge tone="warning">
                {service.desired ? 'Should be on' : 'Should be off'}
              </StatusBadge>
            ) : null}
            {drift ? <StatusBadge tone="warning">Drift</StatusBadge> : null}
            {service.observed !== service.state ? (
              <StatusBadge tone="warning">
                Observed {serviceStateLabel(service.observed)}
              </StatusBadge>
            ) : null}
          </div>

          <DescriptionList
            variant="micro"
            className="mt-1.5 grid gap-x-4 gap-y-1 leading-4 text-muted-foreground sm:grid-cols-2"
          >
            <div className="min-w-0">
              <DescriptionTerm className="inline font-medium uppercase tracking-wide">
                Endpoint{' '}
              </DescriptionTerm>
              <DescriptionDetails className="inline break-all font-mono text-foreground">
                {redact(service.url)}
              </DescriptionDetails>
            </div>
            <div>
              <DescriptionTerm className="inline font-medium uppercase tracking-wide">
                Version{' '}
              </DescriptionTerm>
              <DescriptionDetails className="inline font-mono text-foreground">
                {serviceVersionLabel(service)}
              </DescriptionDetails>
            </div>
            <div>
              <DescriptionTerm className="inline font-medium uppercase tracking-wide">
                Protocol{' '}
              </DescriptionTerm>
              <DescriptionDetails className="inline font-mono text-foreground">
                {serviceProtocolLabel(service)}
              </DescriptionDetails>
            </div>
            <div>
              <DescriptionTerm className="inline font-medium uppercase tracking-wide">
                Process{' '}
              </DescriptionTerm>
              <DescriptionDetails className="inline font-mono text-foreground">
                {service.pid !== null ? `pid ${service.pid}` : 'pid —'}
                {` · uptime ${formatDuration(service.uptimeMs)}`}
                {service.restarts > 0 ? ` · ${service.restarts} restarts` : ''}
              </DescriptionDetails>
            </div>
            {service.bindHost ? (
              <div>
                <DescriptionTerm className="inline font-medium uppercase tracking-wide">
                  Bind{' '}
                </DescriptionTerm>
                <DescriptionDetails className="inline font-mono text-foreground">
                  {service.bindHost}
                  {service.wildcardBind ? ' · all interfaces' : ''}
                </DescriptionDetails>
              </div>
            ) : null}
          </DescriptionList>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {openUrl ? (
            <Button asChild type="button" variant="outline" size="xs">
              <TextLink
                href={openUrl}
                target="_blank"
                rel="noreferrer"
                variant="quiet"
                className="hover:no-underline"
              >
                <ArrowSquareOutIcon className="size-3" aria-hidden="true" />
                Open
              </TextLink>
            </Button>
          ) : null}
          {service.name !== 'hub' ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onAction('start')}
                disabled={busy}
              >
                {runningAction('start') ? (
                  <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <PlayIcon className="size-3" aria-hidden="true" />
                )}
                Start
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onAction('stop')}
                disabled={busy}
              >
                {runningAction('stop') ? (
                  <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <StopIcon className="size-3" aria-hidden="true" />
                )}
                Stop
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onAction('restart')}
                disabled={busy}
              >
                {runningAction('restart') ? (
                  <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
                )}
                Restart
              </Button>
            </>
          ) : (
            <Text as="span" variant="micro" font="mono" tone="muted">
              clara start|stop|restart
            </Text>
          )}
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={onToggleLogs}
            aria-expanded={logsOpen}
          >
            {logsOpen ? 'Hide logs' : 'Logs'}
          </Button>
        </div>
      </div>

      {logsOpen ? (
        <div className="mt-2">
          <ServiceLogs name={service.name} />
        </div>
      ) : null}
    </ListItem>
  )
}

function ServiceLogs({ name }: { name: ServiceName }) {
  const { redact } = usePeek()
  const [data, setData] = useState<ClaraServiceLogsResponse>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const requestSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++requestSeq.current
    setLoading(true)
    setError(undefined)
    try {
      const next = await fetchServiceLogs(name, LOG_TAIL)
      if (seq !== requestSeq.current) return
      setData(next)
    } catch (cause) {
      if (seq !== requestSeq.current) return
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [name])

  useEffect(() => {
    setData(undefined)
    setError(undefined)
    void load()
  }, [load])

  useEffect(
    () => () => {
      requestSeq.current += 1
    },
    []
  )

  const lines = data ? data.lines.slice(-LOG_TAIL) : []

  return (
    <div className="space-y-2 rounded-popover border border-border bg-muted/30 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Text as="span" variant="micro" font="mono" tone="muted">
          {data ? data.path : 'Service log'}
        </Text>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => void load()}
          disabled={loading}
          aria-busy={loading}
        >
          {loading ? (
            <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
          )}
          Refresh logs
        </Button>
      </div>
      {error ? (
        <Notice tone="danger">{redact(error)}</Notice>
      ) : loading && !data ? (
        <ListSkeleton label="Loading logs" rows={1} rowClassName="h-64" />
      ) : lines.length === 0 ? (
        <EmptyState>No log lines for this service yet.</EmptyState>
      ) : (
        <>
          {data?.truncated ? (
            <Notice tone="info">Older log lines were omitted by the hub.</Notice>
          ) : null}
          <List
            ordered
            plain
            className="max-h-64 space-y-1 overflow-y-auto rounded-popover border border-border bg-card p-2"
            aria-label={`${serviceLabel(name)} logs`}
          >
            {lines.map((line, index) => (
              <ListItem key={`${index}:${line}`} className="break-words whitespace-pre-wrap">
                <Text as="span" variant="micro" font="mono" className="leading-relaxed">
                  {redact(line)}
                </Text>
              </ListItem>
            ))}
          </List>
        </>
      )}
    </div>
  )
}
