import { Button } from '@clara/ui/components/button'
import { CopyIcon, DownloadSimpleIcon } from '@phosphor-icons/react'
import { FileView } from '@/components/files/file-viewer'
import { artifactKind } from '@/features/files/artifacts'
import { useArtifactActions, useArtifactRead } from '@/features/files/use-artifacts'

/** A file outside the project, in the same viewer as the project's files. */
export function ArtifactViewer({
  threadID,
  artifactID,
  onSend,
  onClose,
}: {
  threadID: string
  artifactID: string
  onSend: (text: string) => void
  onClose: () => void
}) {
  const query = useArtifactRead(threadID, artifactID)
  const { copyContents, download } = useArtifactActions(threadID)
  const { data } = query
  const text = data?.encoding === 'utf8'
  const isImage = data !== undefined && !text && artifactKind(data) === 'image'
  const image = isImage && !data.truncated ? `data:${data.mime};base64,${data.content}` : undefined
  const tooLarge = data !== undefined && !text && data.truncated
  const copyLabel = isImage ? 'Copy image' : 'Copy contents'

  return (
    <FileView
      path={data?.path ?? ''}
      file={{
        ...query,
        data: data && {
          content: text ? data.content : '',
          size: data.size,
          truncated: text && data.truncated,
          binary: !text,
        },
      }}
      image={image}
      binaryNotice={
        tooLarge
          ? 'This file is too large to open or download here.'
          : 'Clara cannot show this type of file. Download it to open it elsewhere.'
      }
      actions={
        data &&
        !tooLarge && (
          <>
            {(text || isImage) && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => void copyContents(data)}
                title={copyLabel}
                className="max-md:size-11"
              >
                <CopyIcon className="size-3.5 max-md:size-5" />
                <span className="sr-only">{copyLabel}</span>
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => void download(data)}
              title="Download"
              className="max-md:size-11"
            >
              <DownloadSimpleIcon className="size-3.5 max-md:size-5" />
              <span className="sr-only">Download</span>
            </Button>
          </>
        )
      }
      onSend={onSend}
      onClose={onClose}
    />
  )
}
