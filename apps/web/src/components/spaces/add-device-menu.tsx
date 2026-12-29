import { toast } from '@clara/ui/components/sonner'
import type { ClaraSpace } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { pairedDevices } from '@/features/projects/project-devices'
import { useAddSpaceDevice, useHarnesses } from '@/features/spaces/use-spaces'
import { DesktopIcon, SpinnerIcon } from '@phosphor-icons/react'

/** Add one of the paired devices that this space does not use yet. */
export function AddDeviceMenu({ space }: { space: ClaraSpace }) {
  const harnesses = useHarnesses()
  const add = useAddSpaceDevice(space.id)
  const used = new Set(space.devices?.map((device) => device.hostID))
  const devices = pairedDevices(harnesses.data ?? []).filter((device) => !used.has(device.hostID))

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="max-md:h-11" disabled={add.isPending}>
          {add.isPending ? (
            <SpinnerIcon className="size-3.5 animate-spin" />
          ) : (
            <DesktopIcon className="size-3.5" />
          )}
          Add device
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {devices.length === 0 ? (
          <Text variant="caption" tone="muted" className="px-2 py-1.5">
            {harnesses.isLoading
              ? 'Loading devices…'
              : used.size > 0
                ? 'Every paired device is already here. Pair another from the hub panel.'
                : 'No devices are paired yet. Pair one from the hub panel.'}
          </Text>
        ) : (
          devices.map((device) => (
            <DropdownMenuItem
              key={device.hostID}
              className="max-md:min-h-11"
              onSelect={() =>
                add.mutate(device.hostID, {
                  onError: (error) =>
                    toast.error(error instanceof Error ? error.message : 'Could not add it'),
                })
              }
            >
              <span className="min-w-0 flex-1">
                <Text as="span" variant="caption" weight="medium" className="block truncate">
                  {device.name}
                </Text>
                <Text as="span" variant="micro" tone="muted" className="block truncate">
                  {device.harnesses.map((harness) => harness.label).join(' · ')}
                </Text>
              </span>
              {!device.online && (
                <Text as="span" variant="micro" tone="muted">
                  Offline
                </Text>
              )}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
