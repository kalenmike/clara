import { useEffect, useId, useState, type FormEvent } from 'react'

import { toast } from '@clara/ui/components/sonner'
import type { ClaraSpace } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import { useUpdateSpace } from '@/features/spaces/use-spaces'
import { SpinnerIcon } from '@phosphor-icons/react'

export function SpaceStartupScript({ space }: { space: ClaraSpace }) {
  const update = useUpdateSpace(space.id)
  const commandID = useId()
  const commandHintID = useId()
  const [saving, setSaving] = useState(false)
  const [command, setCommand] = useState(space.startupScript ?? '')

  const savedCommand = space.startupScript ?? ''
  const commandDirty = command.trim() !== savedCommand.trim()

  useEffect(() => {
    setCommand(savedCommand)
  }, [space.id, savedCommand])

  const saveCommand = (event: FormEvent) => {
    event.preventDefault()
    const start = command.trim()
    if (!commandDirty || saving) return
    setSaving(true)
    update.mutate(
      { startupScript: start },
      {
        onSuccess: () => toast.success(start ? 'Startup script saved' : 'Startup script cleared'),
        onError: () => toast.error('Could not save the startup script'),
        onSettled: () => setSaving(false),
      }
    )
  }

  return (
    <form onSubmit={saveCommand} className="space-y-2">
      <div className="space-y-1">
        <Label htmlFor={commandID}>Space startup script</Label>
        <Text id={commandHintID} size="xs" tone="muted">
          Runs after the harness creates a new worktree for a Location in this Space. Clara does not
          create worktrees today.
        </Text>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={commandID}
          value={command}
          aria-describedby={commandHintID}
          placeholder="e.g. pnpm install"
          autoComplete="off"
          spellCheck={false}
          maxLength={4096}
          className="font-mono text-xs max-md:h-11"
          onChange={(event) => setCommand(event.target.value)}
        />
        <Button
          type="submit"
          className="max-md:h-11 max-md:w-full"
          disabled={!commandDirty || saving}
        >
          {saving && <SpinnerIcon className="size-4 animate-spin" />}
          Save
        </Button>
      </div>
    </form>
  )
}
