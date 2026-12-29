import { useState } from 'react'
import { CaretDownIcon } from '@phosphor-icons/react'
import type { PanelThread, PanelThreadState } from '@clara/shared-types'
import { formatRelative, formatTimestamp, shortId } from '../lib/format.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { CopyButton } from '@clara/ui/patterns/copy-button'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { StatusBadge, type StatusTone } from '@clara/ui/patterns/status-badge'

const STATE: Record<PanelThreadState, { label: string; tone: StatusTone }> = {
  running: { label: 'Running', tone: 'info' },
  'awaiting-input': { label: 'Needs input', tone: 'warning' },
  idle: { label: 'Idle', tone: 'neutral' },
}

export function ThreadMonitorTable({
  threads,
  now,
  empty,
}: {
  threads: PanelThread[]
  now: number
  empty: string
}) {
  const { masked } = usePeek()
  const [expanded, setExpanded] = useState<string | undefined>()

  if (threads.length === 0) return <EmptyState>{empty}</EmptyState>

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[960px] border-collapse text-left text-xs">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-2 py-2 font-medium">
              State
            </th>
            <th scope="col" className="px-2 py-2 font-medium">
              Thread
            </th>
            <th scope="col" className="px-2 py-2 font-medium">
              Harness
            </th>
            <th scope="col" className="px-2 py-2 font-medium">
              Agent
            </th>
            <th scope="col" className="px-2 py-2 font-medium">
              Directory
            </th>
            <th scope="col" className="px-2 py-2 font-medium">
              Updated
            </th>
            <th scope="col" className="w-8 px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {threads.map((thread) => {
            const key = `${thread.harnessID}:${thread.id}`
            const open = expanded === key
            return (
              <ThreadRow
                key={key}
                thread={thread}
                open={open}
                masked={masked}
                now={now}
                onToggle={() => setExpanded(open ? undefined : key)}
              />
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ThreadRow({
  thread,
  open,
  masked,
  now,
  onToggle,
}: {
  thread: PanelThread
  open: boolean
  masked: boolean
  now: number
  onToggle: () => void
}) {
  const state = STATE[thread.state]
  return (
    <>
      <tr
        className={`cursor-pointer border-t border-border transition ${
          open ? 'state-selected' : 'hover:state-hover'
        }`}
        onClick={onToggle}
      >
        <td className="px-2 py-2">
          <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
        </td>
        <td className="max-w-[320px] px-2 py-2">
          <div className="truncate font-medium text-foreground">
            {thread.title?.trim() || '(untitled thread)'}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <code className="font-mono text-[10px] text-muted-foreground">
              {masked ? PEEK_MASK : shortId(thread.id)}
            </code>
            {thread.archived ? <StatusBadge tone="neutral">archived</StatusBadge> : null}
            {thread.snoozed ? <StatusBadge tone="warning">snoozed</StatusBadge> : null}
            {thread.automation ? <StatusBadge tone="info">automation</StatusBadge> : null}
          </div>
        </td>
        <td className="px-2 py-2">
          <div className="font-medium">{thread.harnessLabel}</div>
          <div className="font-mono text-[10px] text-muted-foreground">{thread.harnessKind}</div>
        </td>
        <td className="px-2 py-2">{thread.agent ?? '—'}</td>
        <td
          className="max-w-[260px] truncate px-2 py-2 font-mono text-[11px] text-foreground"
          title={masked ? undefined : thread.directory}
        >
          {masked ? PEEK_MASK : thread.directory}
        </td>
        <td className="px-2 py-2 text-foreground" title={formatTimestamp(thread.updatedAt)}>
          {formatRelative(thread.updatedAt, now)}
        </td>
        <td className="px-2 py-2 text-right">
          <CaretDownIcon
            className={`mx-auto size-3.5 text-muted-foreground transition ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </td>
      </tr>
      {open ? (
        <tr className="border-t border-border bg-muted">
          <td colSpan={7} className="px-3 py-3">
            <div className="grid gap-x-8 gap-y-1 md:grid-cols-2">
              <div>
                <KeyValue label="Thread ID" mono>
                  <span className="inline-flex items-center gap-2">
                    {masked ? PEEK_MASK : thread.id}
                    {masked ? null : <CopyButton value={thread.id} />}
                  </span>
                </KeyValue>
                <KeyValue label="Harness" mono>
                  {thread.harnessLabel} · {thread.harnessKind}
                </KeyValue>
                <KeyValue label="Model" mono>
                  {thread.model ?? '—'}
                </KeyValue>
                <KeyValue label="Project" mono>
                  {thread.projectID ?? '—'}
                </KeyValue>
              </div>
              <div>
                <KeyValue label="Directory" mono>
                  <span className="inline-flex items-center gap-2">
                    {masked ? PEEK_MASK : thread.directory}
                    {masked ? null : <CopyButton value={thread.directory} />}
                  </span>
                </KeyValue>
                <KeyValue label="Parent thread" mono>
                  {thread.parentID ? (masked ? PEEK_MASK : thread.parentID) : 'root thread'}
                </KeyValue>
                <KeyValue label="Created">{formatTimestamp(thread.createdAt)}</KeyValue>
                <KeyValue label="Updated">{formatTimestamp(thread.updatedAt)}</KeyValue>
              </div>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}
