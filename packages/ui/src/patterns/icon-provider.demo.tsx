import { BellIcon, FolderIcon, GearSixIcon } from '@phosphor-icons/react'
import { IconProvider } from './icon-provider'

const icons = [
  { label: 'Notifications', Icon: BellIcon },
  { label: 'Projects', Icon: FolderIcon },
  { label: 'Settings', Icon: GearSixIcon },
] as const

export default function IconProviderDemo() {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body text-muted-foreground">
        Default light weight and 1.5rem size from IconProvider.
      </p>
      <IconProvider>
        <div className="flex items-center gap-4 text-foreground">
          {icons.map(({ label, Icon }) => (
            <div
              key={label}
              className="flex flex-col items-center gap-1 text-caption text-muted-foreground"
            >
              <Icon />
              <span>{label}</span>
            </div>
          ))}
        </div>
      </IconProvider>
    </div>
  )
}
