import { useEffect, useId, useState } from 'react'
import { CircleNotchIcon, FloppyDiskIcon } from '@phosphor-icons/react'
import type { ClaraCaseDetail, ClaraCaseUpdateBody } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Textarea } from '@clara/ui/components/textarea'
import { caseUpdateInput } from '@/features/cases/case-actions'
import { caseActorLabel } from '@/features/cases/case-presentation'
import { formatRelativeTime } from '@/lib/format'

export function CaseDetailHeader({
  detail,
  spaceName,
  pending = false,
  error,
  onSave,
}: {
  detail: ClaraCaseDetail
  spaceName?: string
  pending?: boolean
  error?: string
  onSave?: (input: ClaraCaseUpdateBody) => void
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
  }, [item.id, item.name, item.description])

  const dirty = name !== item.name || description !== item.description
  const canSave = Boolean(name.trim()) && dirty && !pending

  return (
    <Card className="py-4">
      <CardHeader className="space-y-2 px-4">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          {archived && (
            <Badge variant="outline" className="text-[10px]">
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
        </div>

        {archived ? (
          <>
            <CardTitle className="text-xl leading-snug">
              {item.name.trim() || 'Untitled case'}
            </CardTitle>
            {item.description.trim() ? (
              <p className="break-words text-sm text-muted-foreground">{item.description}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No description.</p>
            )}
          </>
        ) : (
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
              <span className="min-w-0 flex-1 break-words text-[11px] text-muted-foreground">
                {error ? (
                  <span className="text-destructive">{error}</span>
                ) : pending ? (
                  'Saving…'
                ) : dirty ? (
                  'Unsaved changes'
                ) : (
                  'Saved'
                )}
              </span>
              <Button type="submit" size="sm" variant="outline" disabled={!canSave}>
                {pending ? (
                  <CircleNotchIcon className="size-3.5 animate-spin" />
                ) : (
                  <FloppyDiskIcon className="size-3.5" />
                )}
                Save changes
              </Button>
            </div>
          </form>
        )}
      </CardHeader>
      {archived && (
        <CardContent className="px-4">
          <p className="text-xs text-muted-foreground">
            Archived Cases are read-only. Restore this Case to edit its details, link threads, or
            add logs.
          </p>
        </CardContent>
      )}
    </Card>
  )
}
