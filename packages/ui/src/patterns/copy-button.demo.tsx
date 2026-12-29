import { CopyButton } from './copy-button'

const sampleValue = 'clara://pair/8f2c-41ab-9e7d'

export default function CopyButtonDemo() {
  return (
    <div className="flex max-w-sm flex-col gap-2">
      <div className="flex items-center justify-between gap-2 rounded-control border border-border bg-muted/40 px-2 py-1">
        <span className="min-w-0 truncate font-mono text-caption text-foreground">
          {sampleValue}
        </span>
        <CopyButton value={sampleValue} label="Copy pairing code" />
      </div>
      <CopyButton value={sampleValue} label="Copy pairing code" variant="block" />
    </div>
  )
}
