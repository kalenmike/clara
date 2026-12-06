import { useEffect, useId, useRef, useState, type FormEvent } from 'react'

import { toast } from 'sonner'
import type { ClaraSpace } from '@clara/api-contract'
import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import {
  SPACE_AVATAR_COLORS,
  isSpaceAvatarColor,
  type SpaceAvatarColor,
} from '@/features/spaces/space-avatar'
import { SpaceIconError, spaceIconDataURL } from '@/features/spaces/space-icon'
import { useUpdateSpace } from '@/features/spaces/use-spaces'
import { cn } from '@clara/ui/lib/utils'
import { CheckIcon, SpinnerIcon, GearIcon, TrashIcon, ImageSquareIcon } from '@phosphor-icons/react'

const COLOR_SWATCHES: Record<SpaceAvatarColor, string> = {
  pink: 'bg-pink-500',
  mint: 'bg-emerald-500',
  orange: 'bg-orange-500',
  purple: 'bg-purple-500',
  cyan: 'bg-cyan-500',
  lime: 'bg-lime-500',
}

type BusyAction = 'icon' | 'color' | 'command' | null

export function SpaceSettingsFields({ space }: { space: ClaraSpace }) {
  const update = useUpdateSpace(space.id)
  const fileInput = useRef<HTMLInputElement>(null)
  const commandID = useId()
  const commandHintID = useId()
  const [busy, setBusy] = useState<BusyAction>(null)
  const [preview, setPreview] = useState<string | undefined>(space.icon?.override)
  const [colorPreview, setColorPreview] = useState<SpaceAvatarColor | null | undefined>(undefined)
  const [command, setCommand] = useState(space.startupScript ?? '')

  const savedCommand = space.startupScript ?? ''
  const color = colorPreview === undefined ? space.icon?.color : (colorPreview ?? '')
  const override = preview ?? ''
  const activeColor = isSpaceAvatarColor(color) ? color : null
  const hasOverride = Boolean(override.trim())
  const commandDirty = command.trim() !== savedCommand.trim()

  useEffect(() => {
    setPreview(space.icon?.override)
    setColorPreview(undefined)
  }, [space.id, space.icon?.override, space.icon?.color])

  useEffect(() => {
    setCommand(savedCommand)
  }, [space.id, savedCommand])

  const avatarSpace: ClaraSpace = {
    ...space,
    icon: { ...space.icon, override, color },
  }

  const chooseFile = () => fileInput.current?.click()

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    setBusy('icon')
    try {
      const dataURL = await spaceIconDataURL(file)
      setPreview(dataURL)
      await update.mutateAsync({
        icon: { override: dataURL, color: space.icon?.color },
      })
      toast.success('Space icon updated')
    } catch (error) {
      setPreview(space.icon?.override)
      toast.error(error instanceof SpaceIconError ? error.message : 'Could not save the space icon')
    } finally {
      setBusy(null)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const removeIcon = () => {
    setBusy('icon')
    setPreview('')
    update.mutate(
      { icon: { override: '', color: space.icon?.color } },
      {
        onSuccess: () => toast.success('Custom icon removed'),
        onError: () => {
          setPreview(space.icon?.override)
          toast.error('Could not remove the icon')
        },
        onSettled: () => setBusy(null),
      }
    )
  }

  const chooseColor = (next: SpaceAvatarColor | null) => {
    if (busy || next === activeColor) return
    setBusy('color')
    setColorPreview(next)
    update.mutate(
      { icon: { override: space.icon?.override, color: next ?? '' } },
      {
        onSuccess: () =>
          toast.success(next ? `Avatar color set to ${next}` : 'Avatar color cleared'),
        onError: () => {
          setColorPreview(undefined)
          toast.error('Could not save the avatar color')
        },
        onSettled: () => setBusy(null),
      }
    )
  }

  const saveCommand = (event: FormEvent) => {
    event.preventDefault()
    const start = command.trim()
    if (!commandDirty || busy) return
    setBusy('command')
    update.mutate(
      { startupScript: start },
      {
        onSuccess: () => toast.success(start ? 'Startup script saved' : 'Startup script cleared'),
        onError: () => toast.error('Could not save the startup script'),
        onSettled: () => setBusy(null),
      }
    )
  }

  return (
    <section className="space-y-4">
      <div>
        <p className="flex items-center gap-2 text-sm font-medium">
          <GearIcon className="size-4" /> Space settings
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Saved in Clara and shared with every client connected to this hub.
        </p>
      </div>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <SpaceAvatar space={avatarSpace} size="lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <p className="text-sm font-medium">Space icon</p>
              <p className="text-xs text-muted-foreground">
                PNG, JPEG, WebP, GIF, or SVG. Square, 128×128 recommended.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void handleFile(file)
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-md:h-11"
                disabled={busy !== null}
                onClick={chooseFile}
              >
                {busy === 'icon' ? (
                  <SpinnerIcon className="size-3.5 animate-spin" />
                ) : (
                  <ImageSquareIcon className="size-3.5" />
                )}
                {hasOverride ? 'Replace image' : 'Choose image'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="max-md:h-11"
                disabled={busy !== null || !hasOverride}
                onClick={removeIcon}
              >
                <TrashIcon className="size-3.5" /> Remove
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              A custom image is saved in the same field the harness edits. Removing it reveals the
              space's favicon or color.
            </p>
          </div>
        </div>

        {!hasOverride && (
          <div className="space-y-2">
            <div>
              <p className="text-sm font-medium">Avatar color</p>
              <p className="text-xs text-muted-foreground">
                Used when there is no custom image. A color hides the favicon the harness discovered
                for this space; clearing it brings the favicon back.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant={activeColor ? 'outline' : 'secondary'}
                size="sm"
                className="max-md:h-11"
                aria-pressed={!activeColor}
                disabled={busy !== null}
                onClick={() => chooseColor(null)}
              >
                Default
              </Button>
              {SPACE_AVATAR_COLORS.map((swatch) => {
                const selected = activeColor === swatch
                return (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Use ${swatch} for the space avatar`}
                    aria-pressed={selected}
                    disabled={busy !== null}
                    onClick={() => chooseColor(swatch)}
                    className={cn(
                      'flex size-8 items-center justify-center rounded-full outline-none transition-shadow',
                      'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                      'disabled:pointer-events-none disabled:opacity-50 max-md:size-11',
                      COLOR_SWATCHES[swatch],
                      selected && 'ring-2 ring-foreground ring-offset-2 ring-offset-background'
                    )}
                  >
                    {selected && <CheckIcon className="size-4 text-white" />}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <form onSubmit={saveCommand} className="space-y-2">
          <div className="space-y-1">
            <Label htmlFor={commandID}>Space startup script</Label>
            <p id={commandHintID} className="text-xs text-muted-foreground">
              Runs after the harness creates a new worktree for a Location in this Space. Clara does
              not create worktrees today.
            </p>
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
              disabled={!commandDirty || busy !== null}
            >
              {busy === 'command' && <SpinnerIcon className="size-4 animate-spin" />}
              Save
            </Button>
          </div>
        </form>
      </div>
    </section>
  )
}
