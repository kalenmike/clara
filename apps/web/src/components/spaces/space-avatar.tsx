import { useState } from 'react'
import { FolderSimpleIcon } from '@phosphor-icons/react'
import type { ClaraSpace } from '@clara/api-contract'
import { Text } from '@clara/ui/components/typography'
import {
  spaceAvatarSource,
  spaceInitial,
  type SpaceAvatarColor,
  type SpaceAvatarSource,
} from '@/features/spaces/space-avatar'
import { cn } from '@clara/ui/lib/utils'

const SIZES = {
  xs: { box: 'size-5 rounded-trace', icon: 'size-3', variant: 'micro', ring: 'ring-1' },
  sm: { box: 'size-8 rounded-control', icon: 'size-4', variant: 'body', ring: 'ring-1' },
  md: { box: 'size-10 rounded-popover', icon: 'size-5', variant: 'reading', ring: 'ring-1' },
  lg: { box: 'size-16 rounded-popover', icon: 'size-7', variant: 'display', ring: 'ring-1' },
} as const

type SpaceAvatarSize = keyof typeof SIZES

const COLOR_CLASSES: Record<SpaceAvatarColor, string> = {
  pink: 'bg-pink-100 text-pink-700 dark:bg-pink-950/70 dark:text-pink-200',
  mint: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-200',
  orange: 'bg-orange-100 text-orange-700 dark:bg-orange-950/70 dark:text-orange-200',
  purple: 'bg-purple-100 text-purple-700 dark:bg-purple-950/70 dark:text-purple-200',
  cyan: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-200',
  lime: 'bg-lime-100 text-lime-800 dark:bg-lime-950/70 dark:text-lime-200',
}

function withOverrideRemoved(space: ClaraSpace): ClaraSpace {
  return { ...space, icon: { ...space.icon, override: '' } }
}

/**
 * Pick the first renderable source. If a custom image fails to load, try the
 * color or discovered favicon behind it before falling back to the folder.
 */
function resolveSource(space: ClaraSpace, failed: ReadonlySet<string>): SpaceAvatarSource {
  const candidates = [spaceAvatarSource(space), spaceAvatarSource(withOverrideRemoved(space))]
  const seen = new Set<string>()

  for (const candidate of candidates) {
    if (candidate.kind !== 'image') return candidate
    if (failed.has(candidate.src) || seen.has(candidate.src)) continue
    seen.add(candidate.src)
    return candidate
  }

  return { kind: 'default' }
}

export function SpaceAvatar({
  space,
  size = 'md',
  className,
}: {
  space: ClaraSpace
  size?: SpaceAvatarSize
  className?: string
}) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const source = resolveSource(space, failed)
  const dimensions = SIZES[size]

  if (source.kind === 'image') {
    return (
      <img
        src={source.src}
        alt=""
        aria-hidden
        draggable={false}
        className={cn(
          'shrink-0 object-cover ring-foreground/0',
          dimensions.box,
          dimensions.ring,
          className
        )}
        onError={() => {
          const src = source.src
          setFailed((current) => new Set(current).add(src))
        }}
      />
    )
  }

  if (source.kind === 'color') {
    return (
      <Text
        as="span"
        aria-hidden
        variant={dimensions.variant}
        weight="semibold"
        className={cn(
          'flex shrink-0 items-center justify-center ring-foreground/10',
          dimensions.box,
          dimensions.ring,
          COLOR_CLASSES[source.color],
          className
        )}
      >
        {spaceInitial(space)}
      </Text>
    )
  }

  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center bg-muted text-muted-foreground ring-foreground/10',
        dimensions.box,
        dimensions.ring,
        className
      )}
    >
      <FolderSimpleIcon className={dimensions.icon} />
    </span>
  )
}
