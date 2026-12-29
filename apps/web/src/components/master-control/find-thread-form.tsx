import { ArrowLeftIcon, SpinnerIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import { threadLookupError } from '@/features/master-control/master-control'

export function FindThreadForm({
  value,
  pending,
  error,
  onChange,
  onSubmit,
  onBack,
}: {
  value: string
  pending: boolean
  error: unknown
  onChange: (value: string) => void
  onSubmit: () => void
  onBack: () => void
}) {
  return (
    <form
      className="flex min-w-0 flex-col gap-3 px-4 pb-4"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <Label htmlFor="master-control-thread-id">Thread ID</Label>
      <Input
        id="master-control-thread-id"
        autoFocus
        value={value}
        // Read-only instead of disabled: the field keeps focus during a lookup.
        readOnly={pending}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Paste a thread ID or link"
        className="font-mono"
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'master-control-thread-error' : undefined}
      />
      {Boolean(error) && (
        <Text
          as="p"
          id="master-control-thread-error"
          role="alert"
          variant="caption"
          tone="destructive"
        >
          {threadLookupError(error)}
        </Text>
      )}
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeftIcon className="size-4" /> Back
        </Button>
        <Button type="submit" disabled={pending || !value.trim()}>
          {pending && <SpinnerIcon className="size-4 animate-spin" />}
          Open thread
        </Button>
      </div>
    </form>
  )
}
