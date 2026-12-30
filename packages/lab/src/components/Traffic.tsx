import { useMemo, useState } from 'react'
import { Card } from '@clara/ui/components/card'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { Disclosure, DisclosureSummary } from '@clara/ui/components/disclosure'
import { Input } from '@clara/ui/components/input'
import { Checkbox } from '@clara/ui/components/checkbox'
import { Notice } from '@clara/ui/patterns/notice'
import { Button } from '@clara/ui/components/button'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Label } from '@clara/ui/components/label'
import { CodeBlock, Heading, InlineCode, Text } from '@clara/ui/components/typography'
import type { CallRecord } from '../types'
import type { LabStream } from '../useLab'
import { clock, duration, short } from '../lib/format'
import { Icon } from './Icon'
import { CopyButton, JsonView } from './Json'

type Tab = 'calls' | 'events'

export function Traffic({ stream }: { stream: LabStream }) {
  const [tab, setTab] = useState<Tab>('calls')
  const [filter, setFilter] = useState('')
  const [hideHeartbeats, setHideHeartbeats] = useState(true)

  const calls = useMemo(() => {
    const text = filter.toLowerCase()
    return stream.calls.filter((call) => {
      if (hideHeartbeats && call.source === 'heartbeat') return false
      if (!text) return true
      return call.tool.toLowerCase().includes(text) || call.source.toLowerCase().includes(text)
    })
  }, [stream.calls, filter, hideHeartbeats])

  const events = useMemo(() => {
    const text = filter.toLowerCase()
    if (!text) return stream.events
    return stream.events.filter(
      (event) =>
        event.type.toLowerCase().includes(text) ||
        String(event.run_id).includes(text) ||
        JSON.stringify(event.payload).toLowerCase().includes(text)
    )
  }, [stream.events, filter])

  const errorCount = stream.calls.filter((call) => call.isError || call.error).length

  const download = (): void => {
    const rows = [
      ...stream.calls.map((call) => ({ ...call, kind: 'call' })),
      ...stream.events.map((event) => ({ ...event, kind: 'event', at: event.created_at })),
    ].sort((left, right) => left.at.localeCompare(right.at))
    const blob = new Blob([rows.map((row) => JSON.stringify(row)).join('\n')], {
      type: 'application/x-ndjson',
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'clara-lab-traffic.jsonl'
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="view traffic-view">
      <header className="view-head">
        <div>
          <Text as="div" variant="inherit" weight="semibold" overline className="view-kicker">
            Transport
          </Text>
          <Heading level={1}>Traffic</Heading>
          <Text as="p" variant="inherit" tone="muted">
            Every MCP call and engine event the lab has seen this session.
          </Text>
        </div>
        <div className="view-head-actions">
          {errorCount ? <StatusBadge tone="danger">{errorCount} failed</StatusBadge> : null}
          <Button type="button" onClick={download} variant="outline">
            Download JSONL
          </Button>
        </div>
      </header>

      <div className="traffic-toolbar">
        <div className="segmented">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={`segmented-item ${tab === 'calls' ? 'active' : ''}`}
            onClick={() => setTab('calls')}
          >
            MCP calls{' '}
            <Text as="span" variant="inherit" font="mono">
              {stream.calls.length}
            </Text>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={`segmented-item ${tab === 'events' ? 'active' : ''}`}
            onClick={() => setTab('events')}
          >
            Events{' '}
            <Text as="span" variant="inherit" font="mono">
              {stream.events.length}
            </Text>
          </Button>
        </div>
        <Label className="search-box grow font-normal leading-normal">
          <Icon name="search" size={14} />
          <Input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Filter by tool, source, event type, run, or payload"
          />
        </Label>
        {tab === 'calls' ? (
          <Label className="check font-normal leading-normal">
            <Checkbox
              checked={hideHeartbeats}
              onCheckedChange={(value) => setHideHeartbeats(value === true)}
            />
            Hide heartbeats
          </Label>
        ) : null}
      </div>

      <Card className="traffic-panel">
        {tab === 'calls' ? (
          <div className="call-list">
            {calls.length ? (
              calls
                .slice()
                .reverse()
                .map((call) => <CallRow key={call.id} call={call} />)
            ) : (
              <EmptyState>No MCP calls yet.</EmptyState>
            )}
          </div>
        ) : null}

        {tab === 'events' ? (
          <div className="event-list">
            {events.length ? (
              events
                .slice()
                .reverse()
                .map((event) => (
                  <Disclosure key={event.id} className="event-row">
                    <DisclosureSummary>
                      <Text as="span" variant="inherit" font="mono" className="event-time">
                        {clock(event.created_at)}
                      </Text>
                      <InlineCode>{event.type}</InlineCode>
                      <StatusBadge tone="neutral">run #{event.run_id}</StatusBadge>
                      <Text as="span" variant="inherit" tone="muted">
                        {short(event.payload, 180)}
                      </Text>
                    </DisclosureSummary>
                    <div className="row-between">
                      <Text as="span" variant="inherit" tone="muted">
                        event {event.id}
                      </Text>
                      <CopyButton value={event.payload} />
                    </div>
                    <JsonView value={event.payload} />
                  </Disclosure>
                ))
            ) : (
              <EmptyState>No events yet.</EmptyState>
            )}
          </div>
        ) : null}
      </Card>

      <SectionCard title="MCP server instructions" collapsible>
        <CodeBlock className="contents" preClassName="prompt">
          {stream.snapshot?.instructions ?? 'No instructions loaded.'}
        </CodeBlock>
      </SectionCard>
    </div>
  )
}

function CallRow({ call }: { call: CallRecord }) {
  return (
    <Disclosure className={`call-row ${call.isError ? 'call-error' : ''}`}>
      <DisclosureSummary>
        <Text as="span" variant="inherit" font="mono" className="event-time">
          {clock(call.at)}
        </Text>
        <StatusBadge
          tone={
            call.source === 'heartbeat' ? 'neutral' : call.source === 'system' ? 'warning' : 'info'
          }
        >
          {call.source}
        </StatusBadge>
        <InlineCode>{call.tool}</InlineCode>
        <Text as="span" variant="inherit" tone="muted">
          {duration(call.durationMs)}
        </Text>
        {call.isError ? <StatusBadge tone="danger">error</StatusBadge> : null}
        {!call.isError && call.error ? <StatusBadge tone="danger">failed</StatusBadge> : null}
      </DisclosureSummary>
      <div className="call-body">
        <div>
          <div className="row-between">
            <Heading level={4}>Arguments</Heading>
            <CopyButton value={call.args} />
          </div>
          <JsonView value={call.args} maxHeight={240} />
        </div>
        <div>
          <div className="row-between">
            <Heading level={4}>{call.error ? 'Error' : 'Result'}</Heading>
            <CopyButton value={call.error ?? call.result} />
          </div>
          {call.error ? <Notice tone="danger">{call.error}</Notice> : null}
          <JsonView value={call.result} maxHeight={360} />
        </div>
      </div>
    </Disclosure>
  )
}
