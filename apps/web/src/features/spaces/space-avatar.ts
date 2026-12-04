import type { ClaraSpace } from '@clara/api-contract'
import { spaceLabel } from '@/features/spaces/space-list'

/** The palette keys the harness accepts for a generated space avatar. */
export const SPACE_AVATAR_COLORS = ['pink', 'mint', 'orange', 'purple', 'cyan', 'lime'] as const

export type SpaceAvatarColor = (typeof SPACE_AVATAR_COLORS)[number]

export type SpaceAvatarSource =
  { kind: 'image'; src: string } | { kind: 'color'; color: SpaceAvatarColor } | { kind: 'default' }

export function isSpaceAvatarColor(value: unknown): value is SpaceAvatarColor {
  return typeof value === 'string' && SPACE_AVATAR_COLORS.includes(value as SpaceAvatarColor)
}

/**
 * Only render sources that are safe to place in an image tag. The harness stores
 * data URLs for both the user's icon and its discovered favicon.
 */
function imageSource(value: string | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed
  }
  return null
}

/**
 * Mirror the harness's precedence: a custom image wins, then an explicit palette
 * color, then the favicon the server discovered in the Space's Locations. A
 * color intentionally hides the discovered favicon until the color is cleared.
 */
export function spaceAvatarSource(project: ClaraSpace): SpaceAvatarSource {
  const override = imageSource(project.icon?.override)
  if (override) return { kind: 'image', src: override }

  if (isSpaceAvatarColor(project.icon?.color)) {
    return { kind: 'color', color: project.icon.color }
  }

  const url = imageSource(project.icon?.url)
  if (url) return { kind: 'image', src: url }

  return { kind: 'default' }
}

/** The first character of the Space label, used by color avatars. */
export function spaceInitial(project: ClaraSpace): string {
  const label = spaceLabel(project)
  return Array.from(label)[0]?.toUpperCase() ?? '?'
}
