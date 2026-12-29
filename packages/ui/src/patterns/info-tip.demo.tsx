import { InfoTip } from './info-tip'

export default function InfoTipDemo() {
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
