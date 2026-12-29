import * as React from 'react'
import { Label } from './label'
import { Switch } from './switch'

export default function SwitchDemo() {
  const [notifications, setNotifications] = React.useState(true)
  const [compact, setCompact] = React.useState(false)

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-4">
        <div className="grid gap-1">
          <Label htmlFor="switch-demo-notifications">Desktop notifications</Label>
          <p className="text-caption text-muted-foreground">Show alerts when a thread finishes.</p>
        </div>
        <Switch
          id="switch-demo-notifications"
          checked={notifications}
          onCheckedChange={setNotifications}
        />
      </div>
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="switch-demo-compact" className="font-normal">
          Compact thread list
        </Label>
        <Switch id="switch-demo-compact" size="sm" checked={compact} onCheckedChange={setCompact} />
      </div>
    </div>
  )
}
