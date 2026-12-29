import { useEffect, useRef, useState } from 'react'

import { toast } from '@clara/ui/components/sonner'
import type { ClaraSpace } from '@clara/api-contract'
import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { Button } from '@clara/ui/components/button'
import { FileInput } from '@clara/ui/components/file-input'
import { Text } from '@clara/ui/components/typography'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import {
  SPACE_AVATAR_COLORS,
  isSpaceAvatarColor,
  type SpaceAvatarColor,
} from '@/features/spaces/space-avatar'
import { SpaceIconError, spaceIconDataURL } from '@/features/spaces/space-icon'
import { useUpdateSpace } from '@/features/spaces/use-spaces'
import { cn } from '@clara/ui/lib/utils'
import {
  CheckIcon,
  ImageSquareIcon,
  PencilSimpleIcon,
  SpinnerIcon,
  TrashIcon,
} from '@phosphor-icons/react'

const COLOR_SWATCHES: Record<SpaceAvatarColor, string> = {
  pink: 'bg-pink-500',
  mint: 'bg-emerald-500',
  orange: 'bg-orange-500',
  purple: 'bg-purple-500',
  cyan: 'bg-cyan-500',
  lime: 'bg-lime-500',
}

type BusyAction = 'icon' | 'color' | null

export function SpaceIconEditor({ space }: { space: ClaraSpace }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <div className="relative shrink-0">
        <SpaceAvatar space={space} size="md" />
        <Button
          type="button"
          variant="outline"
          size="icon-xs"
          aria-label="Edit Space icon"
          aria-haspopup="dialog"
          className={cn(
            'absolute -right-1.5 -bottom-1.5 rounded-full bg-background p-0 text-muted-foreground shadow-xs',
            "before:absolute before:-inset-2.5 before:content-['']",
            'hover:state-hover hover:text-foreground'
          )}
          onClick={() => setOpen(true)}
        >
          <PencilSimpleIcon className="size-3" weight="bold" />
        </Button>
      </div>
      <SpaceIconDialog space={space} open={open} onOpenChange={setOpen} />
    </>
  )
}

export function SpaceIconDialog({
  space,
  open,
  onOpenChange,
}: {
  space: ClaraSpace
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const update = useUpdateSpace(space.id)
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<BusyAction>(null)
  const [preview, setPreview] = useState<string | undefined>(space.icon?.override)
  const [colorPreview, setColorPreview] = useState<SpaceAvatarColor | null | undefined>(undefined)

  const color = colorPreview === undefined ? space.icon?.color : (colorPreview ?? '')
  const override = preview ?? ''
  const activeColor = isSpaceAvatarColor(color) ? color : null
  const hasOverride = Boolean(override.trim())

  useEffect(() => {
    if (!open) return
    setPreview(space.icon?.override)
    setColorPreview(undefined)
  }, [open, space.id, space.icon?.override, space.icon?.color])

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Space icon</DialogTitle>
          <DialogDescription>
            Saved in Clara and shared with every client connected to this hub.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <SpaceAvatar space={avatarSpace} size="lg" />
              <div className="min-w-0">
                <Text weight="medium">Custom image</Text>
                <Text variant="caption" tone="muted" className="mt-0.5">
                  PNG, JPEG, WebP, GIF, or SVG. Square, 128×128 recommended.
                </Text>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <FileInput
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
              {hasOverride && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-md:h-11"
                  disabled={busy !== null}
                  onClick={removeIcon}
                >
                  <TrashIcon className="size-3.5" /> Remove image
                </Button>
              )}
            </div>

            {hasOverride && (
              <Text variant="caption" tone="muted">
                A custom image overrides the avatar color and discovered favicon. Removing it
                reveals the avatar color or favicon again.
              </Text>
            )}
          </div>

          {!hasOverride && (
            <div className="space-y-2">
              <div>
                <Text weight="medium">Avatar color</Text>
                <Text variant="caption" tone="muted">
                  Used when there is no custom image. A color hides the discovered favicon; Default
                  brings it back.
                </Text>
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
                    <Button
                      key={swatch}
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Use ${swatch} for the Space avatar`}
                      aria-pressed={selected}
                      disabled={busy !== null}
                      onClick={() => chooseColor(swatch)}
                      className={cn(
                        'flex size-8 items-center justify-center rounded-full p-0 outline-none transition-shadow hover:bg-none!',
                        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                        'disabled:pointer-events-none disabled:opacity-50 max-md:size-11',
                        selected && 'ring-2 ring-foreground ring-offset-2 ring-offset-background'
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-full items-center justify-center rounded-full',
                          COLOR_SWATCHES[swatch]
                        )}
                      >
                        {selected && <CheckIcon className="size-4 text-white" />}
                      </span>
                    </Button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Done</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
