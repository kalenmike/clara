import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import { UserAvatar } from '@/components/profile/user-avatar'
import { useUserProfile } from '@/features/profile/use-user-profile'
import {
  DEFAULT_USER_AVATAR,
  USER_AVATAR_OPTIONS,
  USER_PROFILE_COLORS,
  saveUserProfile,
  type UserProfile,
} from '@/features/profile/user-profile'
import { CheckIcon, PaletteIcon, ArrowCounterClockwiseIcon, UserIcon } from '@phosphor-icons/react'

export function ProfileCard() {
  const profile = useUserProfile()

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-sm">
              <UserIcon className="size-4" /> Your profile
            </CardTitle>
            <CardDescription>
              Choose the color and character Clara uses for you in chat.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => saveUserProfile({ color: null, avatar: null })}
            disabled={profile.color === null && profile.avatar === DEFAULT_USER_AVATAR}
          >
            <ArrowCounterClockwiseIcon className="size-3.5" />
            Reset
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <ProfilePreview profile={profile} />
        <ProfileColorPicker color={profile.color} />
        <ProfileAvatarPicker profile={profile} />
      </CardContent>
    </Card>
  )
}

function ProfilePreview({ profile }: { profile: UserProfile }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-3">
      <UserAvatar
        avatar={profile.avatar}
        color={profile.color}
        className="size-10"
        artClassName="size-5"
      />
      <div className="min-w-0">
        <div className="text-sm font-medium">You</div>
        <p className="text-xs text-muted-foreground">
          This is how your messages and confirmations look.
        </p>
      </div>
    </div>
  )
}

function ProfileColorPicker({ color }: { color: string | null }) {
  const presetSelected = USER_PROFILE_COLORS.some((option) => option.value === color)

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs font-medium">
        <PaletteIcon className="size-3.5 text-muted-foreground" /> Color
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Profile color">
        <Button
          type="button"
          size="sm"
          variant={color === null ? 'secondary' : 'outline'}
          aria-pressed={color === null}
          onClick={() => saveUserProfile({ color: null })}
        >
          Theme color
        </Button>

        {USER_PROFILE_COLORS.map((option) => {
          const active = color === option.value
          return (
            <button
              key={option.value}
              type="button"
              title={option.label}
              aria-label={`Use ${option.label} color`}
              aria-pressed={active}
              onClick={() => saveUserProfile({ color: option.value })}
              className={cn(
                'relative inline-flex size-7 items-center justify-center rounded-full ring-2 ring-offset-2 ring-offset-background transition',
                active ? 'ring-foreground' : 'ring-transparent hover:ring-foreground/30'
              )}
              style={{ backgroundColor: option.value }}
            >
              {active && <CheckIcon className="size-3.5 text-white" />}
            </button>
          )
        })}

        <CustomColorInput color={color} presetSelected={presetSelected} />
      </div>
      <p className="text-[11px] text-muted-foreground">
        Theme color follows the selected palette. A custom color applies to your avatar only, with a
        text color chosen for contrast.
      </p>
    </div>
  )
}

function CustomColorInput({
  color,
  presetSelected,
}: {
  color: string | null
  presetSelected: boolean
}) {
  const showSwatch = color === null || presetSelected

  return (
    <label
      className="relative inline-flex size-7 cursor-pointer items-center justify-center overflow-hidden rounded-full border text-muted-foreground ring-2 ring-transparent ring-offset-2 ring-offset-background transition hover:ring-foreground/30"
      title="Custom color"
      style={color && !presetSelected ? { backgroundColor: color } : undefined}
    >
      {showSwatch && (
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-[conic-gradient(from_45deg,var(--color-violet-500),var(--color-sky-500),var(--color-emerald-500),var(--color-amber-500),var(--color-rose-500),var(--color-violet-500))]"
        />
      )}
      <PaletteIcon className="relative size-3.5 text-white drop-shadow" />
      <input
        type="color"
        aria-label="Custom profile color"
        value={color ?? USER_PROFILE_COLORS[0].value}
        onChange={(event) => saveUserProfile({ color: event.target.value })}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  )
}

function ProfileAvatarPicker({ profile }: { profile: UserProfile }) {
  return (
    <div className="space-y-2">
      <div className="text-xs font-medium">Profile picture</div>
      <div className="grid grid-cols-5 gap-2" role="group" aria-label="Profile picture">
        {USER_AVATAR_OPTIONS.map((option) => {
          const active = profile.avatar === option.id
          return (
            <button
              key={option.id}
              type="button"
              title={option.label}
              aria-label={`Use ${option.label} profile picture`}
              aria-pressed={active}
              onClick={() => saveUserProfile({ avatar: option.id })}
              className={cn(
                'flex flex-col items-center gap-1 rounded-lg p-1.5 transition',
                active ? 'bg-accent' : 'hover:bg-muted'
              )}
            >
              <span className="relative">
                <UserAvatar
                  avatar={option.id}
                  color={profile.color}
                  className="size-10"
                  artClassName="size-5"
                />
                {active && (
                  <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-foreground text-background">
                    <CheckIcon className="size-2.5" />
                  </span>
                )}
              </span>
              <span className="text-[10px] text-muted-foreground">{option.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
