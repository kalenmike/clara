import type { RefObject } from 'react'
import { UploadIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { FileInput } from '@clara/ui/components/file-input'
import { Textarea } from '@clara/ui/components/textarea'
import { Text } from '@clara/ui/components/typography'

type ThemeImportSourceProps = {
  fileInput: RefObject<HTMLInputElement | null>
  text: string
  onTextChange: (value: string) => void
  onFile: (file: File | undefined) => void
}

export function ThemeImportSource({
  fileInput,
  text,
  onTextChange,
  onFile,
}: ThemeImportSourceProps) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <FileInput
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            onFile(file)
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => fileInput.current?.click()}
        >
          <UploadIcon className="size-4" />
          Choose JSON file
        </Button>
        <Text as="span" size="tiny" tone="muted">
          or paste it below
        </Text>
      </div>

      <Textarea
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
        placeholder={'{\n  "schemaVersion": 1,\n  "name": "My theme",\n  ...\n}'}
        spellCheck={false}
        aria-label="Theme JSON"
        className="min-h-40 font-mono text-xs"
      />
    </>
  )
}
