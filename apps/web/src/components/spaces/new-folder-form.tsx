import { useId, useState } from 'react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import { FolderPlusIcon, SpinnerIcon } from '@phosphor-icons/react'
import {
  canSubmitNewDirectory,
  normalizeNewDirectoryPath,
} from '@/features/spaces/directory-picker'
import { useCreateDirectory } from '@/features/spaces/use-directories'

export function NewFolderForm({
  harnessID,
  parent,
  onCreated,
}: {
  harnessID: string | undefined
  parent: string | undefined
  onCreated: (path: string) => void
}) {
  const create = useCreateDirectory(harnessID)
  const inputID = useId()
  const errorID = `${inputID}-error`
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const normalized = normalizeNewDirectoryPath(value)
  const canSubmit = Boolean(
    canSubmitNewDirectory(value, parent !== undefined) && harnessID && !create.isPending
  )

  const submit = () => {
    if (!harnessID || !parent || !normalized || create.isPending) return
    setError(null)
    create.mutate(
      { parent, path: normalized },
      {
        onSuccess: (created) => {
          setValue('')
          onCreated(created.path)
        },
        onError: (cause) => {
          setError(cause instanceof Error ? cause.message : 'Could not create the folder')
        },
      }
    )
  }

  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <Label htmlFor={inputID} className="flex items-center gap-1.5">
        <FolderPlusIcon className="size-3.5" /> New folder
      </Label>
      <div className="flex gap-2">
        <Input
          id={inputID}
          value={value}
          placeholder="work/app"
          onChange={(event) => setValue(event.target.value)}
          disabled={create.isPending}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorID : undefined}
        />
        <Button type="submit" variant="outline" disabled={!canSubmit}>
          {create.isPending && <SpinnerIcon className="size-3.5 animate-spin" />}
          Create folder
        </Button>
      </div>
      <Text variant="caption" tone="muted">
        Relative to the current folder. Missing folders are created too.
      </Text>
      {error && (
        <Text id={errorID} role="alert" variant="caption" tone="destructive">
          {error}
        </Text>
      )}
    </form>
  )
}
