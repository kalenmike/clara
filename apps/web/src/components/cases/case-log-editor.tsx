import { useId, useState } from 'react'
import { SpinnerIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Textarea } from '@clara/ui/components/textarea'
import { Text } from '@clara/ui/components/typography'

/** In-place editor for a human Case log entry. */
export function CaseLogEditor({
  initialCategory = '',
  initialBody = '',
  suggestions,
  submitLabel = 'Add log entry',
  pending = false,
  error,
  onSubmit,
  onCancel,
}: {
  initialCategory?: string
  initialBody?: string
  suggestions: readonly string[]
  submitLabel?: string
  pending?: boolean
  error?: string
  onSubmit: (category: string, body: string) => void
  onCancel?: () => void
}) {
  const [category, setCategory] = useState(initialCategory)
  const [body, setBody] = useState(initialBody)
  const categoryID = useId()
  const bodyID = useId()
  const listID = useId()
  const canSubmit = Boolean(category.trim() && body.trim()) && !pending

  return (
    <form
      className="space-y-3 rounded-popover border p-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!canSubmit) return
        onSubmit(category, body)
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={categoryID}>Category</Label>
        <Input
          id={categoryID}
          list={listID}
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          placeholder="Summary, Update, Decision…"
          disabled={pending}
        />
        <datalist id={listID}>
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={bodyID}>Body</Label>
        <Textarea
          id={bodyID}
          value={body}
          rows={4}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Write the entry"
          disabled={pending}
        />
      </div>
      {error && (
        <Text as="p" variant="caption" tone="destructive" className="break-words">
          {error}
        </Text>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={!canSubmit}>
          {pending && <SpinnerIcon className="size-3.5 animate-spin" />}
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
