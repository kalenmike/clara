import type { ComponentType, CSSProperties } from 'react'
import { Avatar, AvatarFallback } from '@clara/ui/components/avatar'
import { cn } from '@clara/ui/lib/utils'
import { DEFAULT_USER_AVATAR, type UserAvatarId } from '@/features/profile/user-profile'
type ArtProps = { className?: string }

const ART_CLASS = 'size-5'

function Astronaut({ className }: ArtProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn(ART_CLASS, className)}
    >
      <circle cx="12" cy="11.5" r="6.2" />
      <path
        d="M8.5 10.6c0-2 1.6-3.4 3.5-3.4s3.5 1.4 3.5 3.4v1.1c0 2-1.6 3.4-3.5 3.4s-3.5-1.4-3.5-3.4z"
        fill="currentColor"
        fillOpacity={0.2}
      />
      <path d="M6.2 10.6H4.4M19.6 10.6h-1.8M8.1 17.2c1.1.8 2.5 1.3 3.9 1.3s2.8-.5 3.9-1.3" />
      <path d="M12 3.3v1.5" />
      <circle cx="12" cy="2.8" r="0.7" fill="currentColor" stroke="none" />
    </svg>
  )
}

function Robot({ className }: ArtProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn(ART_CLASS, className)}
    >
      <rect x="5" y="7.5" width="14" height="10.5" rx="3" />
      <path d="M12 4v3.5" />
      <circle cx="12" cy="3.2" r="1" fill="currentColor" stroke="none" />
      <circle cx="9.2" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="14.8" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <path d="M9.5 15.5h5M3.5 11v3M20.5 11v3" />
    </svg>
  )
}

function Fox({ className }: ArtProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn(ART_CLASS, className)}
    >
      <path d="M5.5 8 7 4.2l3.2 2.9h3.6L17 4.2 18.5 8" />
      <path d="M5.5 8.2c0 6 2.4 9.8 6.5 11 4.1-1.2 6.5-5 6.5-11" />
      <path d="M9 11.5h.01M15 11.5h.01" strokeWidth={2.4} />
      <path d="M12 15l-1.2 1.3h2.4z" fill="currentColor" stroke="none" />
      <path d="M9.5 18c1.5.8 3.5.8 5 0" />
    </svg>
  )
}

function Cat({ className }: ArtProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn(ART_CLASS, className)}
    >
      <path d="M5.2 8 6.1 4l3.6 2.2h4.6L17.9 4l.9 4" />
      <path d="M5.4 8.5c0 6.1 2.6 9.7 6.6 10.6 4-.9 6.6-4.5 6.6-10.6" />
      <path d="M9.2 11.8h.01M14.8 11.8h.01" strokeWidth={2.4} />
      <path d="M12 14.8l-.9.9h1.8z" fill="currentColor" stroke="none" />
      <path d="M3.5 13.5h3.3M17.2 13.5h3.3M9.4 17.5c1.6.8 3.6.8 5.2 0" />
    </svg>
  )
}

function Owl({ className }: ArtProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn(ART_CLASS, className)}
    >
      <path d="M5.2 8.3 6.4 4.2l3.1 2.4h5l3.1-2.4 1.2 4.1" />
      <path d="M5.4 8.5c0 6 2.6 9.8 6.6 10.7 4-.9 6.6-4.7 6.6-10.7" />
      <circle cx="9.2" cy="11.5" r="2.2" />
      <circle cx="14.8" cy="11.5" r="2.2" />
      <circle cx="9.2" cy="11.5" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="14.8" cy="11.5" r="0.7" fill="currentColor" stroke="none" />
      <path d="M12 14l-1.1 1.4h2.2z" fill="currentColor" stroke="none" />
      <path d="M8.2 17.4 7 18.8M15.8 17.4 17 18.8" />
    </svg>
  )
}

const USER_AVATAR_ART: Record<UserAvatarId, ComponentType<ArtProps>> = {
  astronaut: Astronaut,
  robot: Robot,
  fox: Fox,
  cat: Cat,
  owl: Owl,
}

/** White or near-black, whichever reads better on the chosen color. */
function foregroundFor(color: string): string {
  const value = Number.parseInt(color.slice(1), 16)
  const red = (value >> 16) & 0xff
  const green = (value >> 8) & 0xff
  const blue = value & 0xff
  const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255
  return luminance > 0.6 ? '#0b0b0b' : '#ffffff'
}

export function UserAvatar({
  avatar = DEFAULT_USER_AVATAR,
  color = null,
  className,
  artClassName,
}: {
  avatar?: UserAvatarId
  color?: string | null
  className?: string
  artClassName?: string
}) {
  const Art = USER_AVATAR_ART[avatar] ?? USER_AVATAR_ART[DEFAULT_USER_AVATAR]
  const style: CSSProperties | undefined = color
    ? { backgroundColor: color, color: foregroundFor(color) }
    : undefined

  return (
    <Avatar aria-hidden="true" className={cn('size-9', className)}>
      <AvatarFallback
        className={cn(
          'font-medium',
          color ? 'bg-transparent' : 'bg-primary text-primary-foreground'
        )}
        style={style}
      >
        <Art className={artClassName} />
      </AvatarFallback>
    </Avatar>
  )
}
