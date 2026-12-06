import { useEffect, useState } from 'react'
import { CircleNotchIcon, FloppyDiskIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { Textarea } from '@clara/ui/components/textarea'

export function CaseNotesEditor({
  notes,
  pending = false,
  error,
  onSave,
}: {
  notes: string
  pending?: boolean
  error?: string
  onSave: (notes: string) => void
}) {
  const [draft, setDraft] = useState(notes)

  useEffect(() => {
    setDraft(notes)
  }, [notes])

  const dirty = draft !== notes

  return (
    <Card className="py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Your notes</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 px-4">
        <Textarea
          aria-label="Case notes"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Add notes for this Case. Notes stay on the hub."
          className="min-h-28 text-xs"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 flex-1 break-words text-[10px] text-muted-foreground">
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
          <Button
            size="sm"
            variant="outline"
            onClick={() => onSave(draft)}
            disabled={!dirty || pending}
          >
            {pending ? (
              <CircleNotchIcon className="size-3.5 animate-spin" />
            ) : (
              <FloppyDiskIcon className="size-3.5" />
            )}
            Save notes
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
