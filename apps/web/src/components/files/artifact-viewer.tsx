import { CopyIcon, DownloadSimpleIcon } from '@phosphor-icons/react'
import { FileDock, FileDockButton } from '@/components/files/file-dock'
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
              <FileDockButton label={copyLabel} onClick={() => void copyContents(data)}>
                <CopyIcon />
              </FileDockButton>
            )}
            <FileDockButton label="Download" onClick={() => void download(data)}>
              <DownloadSimpleIcon />
            </FileDockButton>
          </>
        )
      }
      onSend={onSend}
      onClose={onClose}
    />
  )
}
