import { tooltipSurfaceClass } from '../lib/surface-skins'
import { Button } from './button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip'

function TooltipOpenState() {
  return (
    <div className="flex justify-center">
      <div data-slot="tooltip-content" className={tooltipSurfaceClass}>
        Copy thread link
      </div>
    </div>
  )
}

function TooltipDemo() {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="outline">Hover me</Button>
        </TooltipTrigger>
        <TooltipContent>Copy thread link</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

export default Object.assign(TooltipDemo, {
  states: [{ label: 'Open', render: TooltipOpenState }],
})
