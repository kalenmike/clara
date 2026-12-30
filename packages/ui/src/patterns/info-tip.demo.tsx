/* eslint-disable react-refresh/only-export-components */
import { cn } from '../lib/utils'
import { popoverSurfaceClass } from '../lib/surface-skins'
import { InfoTip } from './info-tip'

function InfoTipOpenState() {
  return (
    <div
      data-slot="info-tip-content"
      className={cn(popoverSurfaceClass, 'block w-full max-w-72 p-3 text-caption')}
    >
      Thread history stays on this hub and is removed after the retention period.
    </div>
  )
}

function InfoTipDemo() {
  return (
    <div className="flex min-h-40 items-center px-2">
      <InfoTip
        label="About local history"
        content="Thread history stays on this hub and is removed after the retention period."
      >
        <p className="max-w-xs text-body text-foreground">
          Local history is kept for 30 days by default.
        </p>
      </InfoTip>
    </div>
  )
}

export default Object.assign(InfoTipDemo, {
  states: [{ label: 'Open', render: InfoTipOpenState }],
})
