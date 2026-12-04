import { ListFilter } from 'lucide-react'
import { Button } from '@clara/ui/components/button'
import { Label } from '@clara/ui/components/label'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@clara/ui/components/popover'
import { Switch } from '@clara/ui/components/switch'
import { useShowArchivedSpaces } from '@/features/spaces/use-show-archived-spaces'
import { useShowEmptySpaces } from '@/features/spaces/use-show-empty-spaces'

export function SpaceFilter() {
  const { showEmpty, setShowEmpty } = useShowEmptySpaces()
  const { showArchived, setShowArchived } = useShowArchivedSpaces()

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0 max-md:size-11"
          aria-label="Filter spaces"
          title="Filter spaces"
        >
          <ListFilter className="size-5 md:size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <PopoverHeader>
          <PopoverTitle>Filter spaces</PopoverTitle>
          <PopoverDescription>
            Empty and archived spaces are hidden by default. These preferences are saved on this
            device.
          </PopoverDescription>
        </PopoverHeader>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="show-empty-spaces" className="font-normal">
              Show empty spaces
            </Label>
            <Switch
              id="show-empty-spaces"
              checked={showEmpty}
              onCheckedChange={setShowEmpty}
              aria-label="Show empty spaces"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="show-archived-spaces" className="font-normal">
              Show archived spaces
            </Label>
            <Switch
              id="show-archived-spaces"
              checked={showArchived}
              onCheckedChange={setShowArchived}
              aria-label="Show archived spaces"
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
