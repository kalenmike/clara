import { useState } from 'react'
import { Button } from '@clara/ui/components/button'

/** A command to run in a terminal, with a copy button. */
export function CommandLine({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
    } catch {
      // The command stays selectable when the clipboard is unavailable.
      setCopied(false)
    }
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-2">
      <code className="min-w-0 flex-1 text-xs break-all select-all">{command}</code>
      <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}
