import { InfoIcon, WarningIcon } from '@phosphor-icons/react'
import { Alert, AlertAction, AlertDescription, AlertTitle } from './alert'
import { Button } from './button'

export default function AlertDemo() {
  return (
    <div className="grid gap-3">
      <Alert>
        <InfoIcon />
        <AlertTitle>Workspace synced</AlertTitle>
        <AlertDescription>Your changes are available on every paired device.</AlertDescription>
        <AlertAction>
          <Button variant="ghost" size="xs">
            Dismiss
          </Button>
        </AlertAction>
      </Alert>
      <Alert variant="destructive">
        <WarningIcon />
        <AlertTitle>Adapter disconnected</AlertTitle>
        <AlertDescription>Reconnect the harness adapter to keep threads syncing.</AlertDescription>
      </Alert>
    </div>
  )
}
