import { FileTree } from '@/components/layout/file-tree'
import { GitPanelMessage } from '@/components/layout/git-panel-parts'

/**
 * The Files tab is the lazy file tree for the thread location. Git views live
 * in the Info tab's Git dock, so the two no longer share a view switch.
 */
export function FilesPanel({
  directory,
  selectedFile,
  onOpenFile,
}: {
  directory: string | undefined
  selectedFile?: string
  onOpenFile: (path: string) => void
}) {
  if (!directory) {
    return (
      <GitPanelMessage
        title="No directory"
        description="This thread is not attached to a project directory."
      />
    )
  }

  return <FileTree directory={directory} selected={selectedFile} onOpen={onOpenFile} />
}
