import { useState } from 'react'
import { CaretDownIcon } from '@phosphor-icons/react'
import type { PanelThread, PanelThreadState } from '@clara/shared-types'
import { formatRelative, formatTimestamp, shortId } from '../lib/format.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { Button } from '@clara/ui/components/button'
import { CopyButton } from '@clara/ui/patterns/copy-button'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { StatusBadge, type StatusTone } from '@clara/ui/patterns/status-badge'
import { InlineCode, Text } from '@clara/ui/components/typography'
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@clara/ui/components/table'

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
    <TableContainer className="overflow-x-auto">
      <Table size="caption" className="min-w-[60rem] border-collapse text-left">
        <TableHeader>
          <TableRow className="uppercase tracking-wide text-muted-foreground">
            <TableHead scope="col" className="px-2 py-2">
              State
            </TableHead>
            <TableHead scope="col" className="px-2 py-2">
              Thread
            </TableHead>
            <TableHead scope="col" className="px-2 py-2">
              Harness
            </TableHead>
            <TableHead scope="col" className="px-2 py-2">
              Agent
            </TableHead>
            <TableHead scope="col" className="px-2 py-2">
              Directory
            </TableHead>
            <TableHead scope="col" className="px-2 py-2">
              Updated
            </TableHead>
            <TableHead className="w-8 px-2 py-2" aria-hidden="true" />
          </TableRow>
        </TableHeader>
        <TableBody>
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
        </TableBody>
      </Table>
    </TableContainer>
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
      <TableRow
        className={`cursor-pointer border-t border-border transition ${
          open ? 'state-selected' : 'hover:state-hover'
        }`}
        onClick={onToggle}
      >
        <TableCell className="px-2 py-2">
          <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
        </TableCell>
        <TableCell className="max-w-[20rem] px-2 py-2">
          <Button
            type="button"
            variant="ghost"
            aria-expanded={open}
            className="h-auto max-w-full justify-start p-0 text-left hover:bg-transparent active:translate-y-0"
            onClick={(event) => {
              // The row handles pointer clicks on its other cells.
              event.stopPropagation()
              onToggle()
            }}
          >
            <Text as="span" variant="caption" weight="medium" className="truncate">
              {thread.title?.trim() || '(untitled thread)'}
            </Text>
          </Button>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <InlineCode className="text-muted-foreground">
              {masked ? PEEK_MASK : shortId(thread.id)}
            </InlineCode>
            {thread.archived ? <StatusBadge tone="neutral">archived</StatusBadge> : null}
            {thread.snoozed ? <StatusBadge tone="warning">snoozed</StatusBadge> : null}
            {thread.automation ? <StatusBadge tone="info">automation</StatusBadge> : null}
          </div>
        </TableCell>
        <TableCell className="px-2 py-2">
          <Text as="div" variant="inherit" weight="medium">
            {thread.harnessLabel}
          </Text>
          <Text as="div" variant="micro" font="mono" tone="muted">
            {thread.harnessKind}
          </Text>
        </TableCell>
        <TableCell className="px-2 py-2">{thread.agent ?? '—'}</TableCell>
        <TableCell
          className="max-w-[16.25rem] truncate px-2 py-2"
          title={masked ? undefined : thread.directory}
        >
          <Text as="span" variant="caption" font="mono" className="text-foreground">
            {masked ? PEEK_MASK : thread.directory}
          </Text>
        </TableCell>
        <TableCell className="px-2 py-2" title={formatTimestamp(thread.updatedAt)}>
          {formatRelative(thread.updatedAt, now)}
        </TableCell>
        <TableCell className="px-2 py-2 text-right">
          <CaretDownIcon
            className={`mx-auto size-3.5 text-muted-foreground transition ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </TableCell>
      </TableRow>
      {open ? (
        <TableRow className="border-t border-border bg-muted">
          <TableCell colSpan={7} className="px-3 py-3">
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
          </TableCell>
        </TableRow>
      ) : null}
    </>
  )
}
