import * as React from 'react'
import { Button } from './button'
import { FileInput } from './file-input'

export default function FileInputDemo() {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = React.useState<string | null>(null)

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
          Choose file
        </Button>
        <FileInput
          ref={inputRef}
          id="file-input-demo"
          className="sr-only"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            setFileName(file?.name ?? null)
          }}
        />
        <span className="text-body text-muted-foreground">{fileName ?? 'No file selected'}</span>
      </div>
      <p className="text-caption text-muted-foreground">
        Selected files are listed by name before upload.
      </p>
    </div>
  )
}
