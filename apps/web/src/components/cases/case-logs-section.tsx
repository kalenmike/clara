import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ArrowSquareOutIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react'
import type { ClaraCaseLog } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Heading, List, ListItem, Text, TextLink } from '@clara/ui/components/typography'
import { CaseLogEditor } from '@/components/cases/case-log-editor'
import {
  caseActorLabel,
  caseLogCategories,
  caseLogSourceLabel,
  caseThreadPath,
} from '@/features/cases/case-presentation'
import { errorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'

type LogInput = { category: string; body: string }

export function CaseLogsSection({
  logs,
  spaceID,
  readOnly = false,
  onAdd,
  onUpdate,
  onDelete,
}: {
  logs: readonly ClaraCaseLog[]
  spaceID?: string
  readOnly?: boolean
  onAdd?: (input: LogInput) => Promise<void> | void
  onUpdate?: (logID: string, input: LogInput) => Promise<void> | void
  onDelete?: (logID: string) => Promise<void> | void
}) {
  const [adding, setAdding] = useState(false)
  const [editingID, setEditingID] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const suggestions = useMemo(() => caseLogCategories(logs), [logs])
  const ordered = useMemo(
    () =>
      [...logs].sort(
        (left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id)
      ),
    [logs]
  )

  const run = async (task: () => Promise<void> | void) => {
    setBusy(true)
    setError(undefined)
    try {
      await task()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const submitAdd = (category: string, body: string) => {
    if (!onAdd) return
    void run(async () => {
      await onAdd({ category, body })
      setAdding(false)
    })
  }

  const submitUpdate = (logID: string, category: string, body: string) => {
    if (!onUpdate) return
    void run(async () => {
      await onUpdate(logID, { category, body })
      setEditingID(null)
    })
  }

  const remove = (logID: string) => {
    if (!onDelete) return
    void run(async () => {
      await onDelete(logID)
      if (editingID === logID) setEditingID(null)
    })
  }

  return (
    <section className="space-y-3" aria-label="Logs">
      <div className="flex flex-wrap items-center gap-2">
        <Heading level={2} variant="body" className="font-semibold tracking-tight">
          Logs
        </Heading>
        <Badge variant="secondary" size="micro">
          {logs.length}
        </Badge>
        {!readOnly && onAdd && !adding && (
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={() => {
              setAdding(true)
              setError(undefined)
            }}
          >
            <PlusIcon className="size-3.5" />
            Add log
          </Button>
        )}
      </div>

      {!readOnly && adding && (
        <CaseLogEditor
          suggestions={suggestions}
          pending={busy}
          error={error}
          onSubmit={submitAdd}
          onCancel={() => {
            setAdding(false)
            setError(undefined)
          }}
        />
      )}

      {!adding && editingID === null && error && (
        <Text as="p" variant="caption" tone="destructive" className="break-words">
          {error}
        </Text>
      )}

      {readOnly && (
        <Text as="p" variant="caption" tone="muted">
          Archived Cases are read-only. Restore this Case to add or edit logs.
        </Text>
      )}

      {ordered.length === 0 ? (
        <Text
          as="p"
          variant="caption"
          tone="muted"
          className="rounded-popover border border-dashed p-6 text-center"
        >
          {readOnly ? 'No log entries were recorded.' : 'No log entries yet.'}
        </Text>
      ) : (
        <List plain className="space-y-2">
          {ordered.map((log) => (
            <CaseLogItem
              key={log.id}
              log={log}
              spaceID={spaceID}
              canManage={!readOnly && log.createdBy.kind === 'human'}
              editing={editingID === log.id}
              suggestions={suggestions}
              pending={busy}
              error={error}
              onEdit={() => {
                setEditingID(log.id)
                setError(undefined)
              }}
              onCancelEdit={() => {
                setEditingID(null)
                setError(undefined)
              }}
              onSave={(category, body) => submitUpdate(log.id, category, body)}
              onDelete={() => remove(log.id)}
            />
          ))}
        </List>
      )}
    </section>
  )
}

function CaseLogItem({
  log,
  spaceID,
  canManage,
  editing,
  suggestions,
  pending,
  error,
  onEdit,
  onCancelEdit,
  onSave,
  onDelete,
}: {
  log: ClaraCaseLog
  spaceID?: string
  canManage: boolean
  editing: boolean
  suggestions: readonly string[]
  pending: boolean
  error?: string
  onEdit: () => void
  onCancelEdit: () => void
  onSave: (category: string, body: string) => void
  onDelete: () => void
}) {
  const sourceLabel = caseLogSourceLabel(log)
  const sourcePath = log.sourceThread ? caseThreadPath(spaceID, log.sourceThread.threadID) : null

  return (
    <ListItem className="rounded-popover border p-3">
      {editing && canManage ? (
        <CaseLogEditor
          key={`${log.id}:${log.updatedAt}`}
          initialCategory={log.category}
          initialBody={log.body}
          suggestions={suggestions}
          submitLabel="Save entry"
          pending={pending}
          error={error}
          onSubmit={onSave}
          onCancel={onCancelEdit}
        />
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" size="micro">
              {log.category}
            </Badge>
            <Text as="span" variant="caption" tone="muted">
              {caseActorLabel(log.createdBy)}
            </Text>
            <Text as="span" variant="micro" tone="muted">
              {formatDateTime(log.createdAt)}
            </Text>
            {canManage && (
              <span className="ml-auto flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2"
                  onClick={onEdit}
                  disabled={pending}
                >
                  <PencilSimpleIcon className="size-3.5" />
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-destructive"
                  onClick={onDelete}
                  disabled={pending}
                >
                  <TrashIcon className="size-3.5" />
                  Delete
                </Button>
              </span>
            )}
          </div>
          <Text
            as="p"
            variant="caption"
            className="whitespace-pre-wrap break-words leading-relaxed"
          >
            {log.body}
          </Text>
          {sourceLabel && (
            <Text as="div" variant="caption" tone="muted">
              {sourcePath ? (
                <TextLink
                  asChild
                  variant="inline"
                  className="inline-flex items-center gap-1 text-muted-foreground underline-offset-2 hover:text-foreground"
                >
                  <Link to={sourcePath}>
                    <ArrowSquareOutIcon className="size-3" />
                    From {sourceLabel}
                  </Link>
                </TextLink>
              ) : (
                <span>From {sourceLabel}</span>
              )}
            </Text>
          )}
        </div>
      )}
    </ListItem>
  )
}
