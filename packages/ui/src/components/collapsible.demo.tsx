import { CaretDownIcon } from '@phosphor-icons/react'
import { Button } from './button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible'

export default function CollapsibleDemo() {
  return (
    <Collapsible defaultOpen className="w-full max-w-sm space-y-2">
      <CollapsibleTrigger asChild>
        <Button variant="outline" className="group w-full justify-between">
          Advanced settings
          <CaretDownIcon className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="rounded-popover border border-border bg-muted/40 p-3 text-body text-muted-foreground">
        Keep the panel open across replies and show tool details inline.
      </CollapsibleContent>
    </Collapsible>
  )
}
