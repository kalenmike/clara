import { useState } from 'react'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'

export function ImagePreview({ src, path }: { src: string; path: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <Text
        as="p"
        tone="muted"
        className="flex flex-1 items-center justify-center p-6 text-muted-foreground"
      >
        This image could not be shown. Download it to open it elsewhere.
      </Text>
    )
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className={cn(THREAD_COLUMN, 'flex justify-center')}>
        <img
          src={src}
          alt={`Preview of ${path}`}
          onError={() => setFailed(true)}
          className="h-fit max-w-full rounded-popover border"
        />
      </div>
    </div>
  )
}
