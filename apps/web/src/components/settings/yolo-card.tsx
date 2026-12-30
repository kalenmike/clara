import { useState } from 'react'
import { LightningIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { toast } from '@clara/ui/components/sonner'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { useUpdateYoloSettings, useYoloSettings } from '@/features/settings/use-yolo'

export function YoloCard() {
  const settings = useYoloSettings()
  const update = useUpdateYoloSettings()
  const [confirming, setConfirming] = useState(false)
  const enabled = settings.data?.enabled

  function change(next: boolean) {
    update.mutate(
      { enabled: next },
      {
        onSuccess: () => setConfirming(false),
        onError: () => toast.error('Could not change YOLO'),
      }
    )
  }

  return (
    <Card id="setting-yolo">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <LightningIcon className="size-4" /> YOLO
        </CardTitle>
        <CardDescription>
          Approve every permission request from every harness, including plans.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Text>Approve everything</Text>
            <Text variant="caption" tone="muted" className="mt-0.5">
              {settings.isError
                ? 'The hub did not return this setting. It may need an update.'
                : 'Applies to every thread and device on this hub. Questions still wait for you.'}
            </Text>
          </div>
          <Switch
            checked={enabled === true}
            disabled={enabled === undefined || update.isPending}
            onCheckedChange={(next) => (next ? setConfirming(true) : change(false))}
            aria-label="Approve every permission request"
          />
        </div>
      </CardContent>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Turn on YOLO?</DialogTitle>
            <DialogDescription>
              Agents can run any command, edit any file, and start on a plan without asking you.
              Requests that are waiting now are approved too.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="max-md:h-11"
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="max-md:h-11"
              disabled={update.isPending}
              onClick={() => change(true)}
            >
              Turn on
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
