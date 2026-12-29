import { Separator } from './separator'

export default function SeparatorDemo() {
  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <p className="text-body font-medium">Thread settings</p>
        <p className="text-body text-muted-foreground">Manage sync and notifications.</p>
      </div>
      <Separator />
      <div className="flex h-5 items-center gap-3 text-body">
        <span>Overview</span>
        <Separator orientation="vertical" />
        <span className="text-muted-foreground">Activity</span>
        <Separator orientation="vertical" />
        <span className="text-muted-foreground">Settings</span>
      </div>
    </div>
  )
}
