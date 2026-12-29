import { useState } from 'react'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'

/** An SVG as an image, which never runs the file's scripts or loads its links. */
export function SvgPreview({ path, content }: { path: string; content: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <Text
        as="p"
        tone="muted"
        className="flex flex-1 items-center justify-center p-6 text-muted-foreground"
      >
        This SVG could not be shown. Open Source to read it.
      </Text>
    )
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      {/* Drawings often assume a white page, and black ones vanish on a dark theme. */}
      <div className={cn(THREAD_COLUMN, 'flex justify-center rounded-popover border bg-white p-4')}>
        <img
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`}
          alt={`Preview of ${path}`}
          onError={() => setFailed(true)}
          className="max-h-[60vh] max-w-full"
        />
      </div>
    </div>
  )
}
