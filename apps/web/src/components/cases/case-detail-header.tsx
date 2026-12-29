import { useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'
import { CircleNotchIcon } from '@phosphor-icons/react'
import type { ClaraCaseDetail, ClaraCaseUpdateBody } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader } from '@clara/ui/components/card'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Textarea } from '@clara/ui/components/textarea'
import { Text } from '@clara/ui/components/typography'
import { caseUpdateInput } from '@/features/cases/case-actions'
import { caseActorLabel } from '@/features/cases/case-presentation'
import { formatRelativeTime } from '@/lib/format'

export function CaseDetailHeader({
  detail,
  spaceName,
  editing = false,
  pending = false,
  error,
  onSave,
  onCancelEdit,
  actions,
}: {
  detail: ClaraCaseDetail
  spaceName?: string
  editing?: boolean
  pending?: boolean
  error?: string
  onSave?: (input: ClaraCaseUpdateBody) => void
  onCancelEdit?: () => void
  actions?: ReactNode
}) {
  const item = detail.case
  const archived = item.archivedAt !== undefined
  const [name, setName] = useState(item.name)
  const [description, setDescription] = useState(item.description)
  const nameID = useId()
  const descriptionID = useId()

  useEffect(() => {
    setName(item.name)
    setDescription(item.description)
  }, [item.id, item.name, item.description, editing])

  const dirty = name !== item.name || description !== item.description
  const canSave = Boolean(name.trim()) && dirty && !pending
  const showForm = editing && !archived

  return (
    <Card className="py-4">
      <CardHeader className="space-y-2 px-4">
        <div className="flex items-start justify-between gap-2">
          <Text
            as="div"
            variant="caption"
            tone="muted"
            className="flex flex-wrap items-center gap-2"
          >
            {archived && (
              <Badge variant="outline" size="micro">
                Archived
              </Badge>
            )}
            <span>updated {formatRelativeTime(item.updatedAt)}</span>
            <span>·</span>
            <span>{caseActorLabel(item.createdBy)}</span>
            {spaceName && (
              <>
                <span>·</span>
                <span>{spaceName}</span>
              </>
            )}
          </Text>
          {actions}
        </div>

        {showForm ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (!canSave) return
              onSave?.(caseUpdateInput(name, description))
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor={nameID}>Name</Label>
              <Input
                id={nameID}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Name this Case"
                disabled={pending}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={descriptionID}>Description</Label>
              <Textarea
                id={descriptionID}
                value={description}
                rows={3}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Optional context for this Case"
                disabled={pending}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text as="span" variant="caption" tone="muted" className="min-w-0 flex-1 break-words">
                {error ? (
                  <span className="text-destructive">{error}</span>
                ) : pending ? (
                  'Saving…'
                ) : dirty ? (
                  'Unsaved changes'
                ) : null}
              </Text>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={onCancelEdit}
                  disabled={pending}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={!canSave}>
                  {pending && <CircleNotchIcon className="size-3.5 animate-spin" />}
                  Save
                </Button>
              </div>
            </div>
          </form>
        ) : (
          <>
            <Text as="div" variant="title" font="heading" weight="medium" className="leading-snug">
              {item.name.trim() || 'Untitled case'}
            </Text>
            {item.description.trim() ? (
              <Text as="p" tone="muted" className="break-words">
                {item.description}
              </Text>
            ) : (
              <Text as="p" tone="muted">
                No description.
              </Text>
            )}
          </>
        )}
      </CardHeader>
      {archived && (
        <CardContent className="px-4">
          <Text as="p" variant="caption" tone="muted">
            Archived Cases are read-only. Restore this Case to edit its details, link threads, or
            add logs.
          </Text>
        </CardContent>
      )}
    </Card>
  )
}
