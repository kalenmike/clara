import { Tabs, TabsContent, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { GitPanel } from '@/components/layout/git-panel'
import { FileTree } from '@/components/layout/file-tree'
import { GitPanelMessage } from '@/components/layout/git-panel-parts'
import type { CommitWindow } from '@/features/git/use-git'

export type FilesView = 'tree' | 'git'

/**
 * One dock for the workspace: the lazy file tree and the existing Git view
 * share the same panel and height, so they do not fight for the narrow column.
 */
export function FilesPanel({
  directory,
  projectID,
  canonical,
  commitWindow,
  view,
  onViewChange,
  selectedFile,
  onOpenFile,
}: {
  directory: string | undefined
  projectID: string | undefined
  canonical: string | undefined
  commitWindow: CommitWindow | undefined
  view: FilesView
  onViewChange: (view: FilesView) => void
  selectedFile?: string
  onOpenFile: (path: string) => void
}) {
  if (!directory) {
    return (
      <GitPanelMessage
        title="No directory"
        description="This session is not attached to a project directory."
      />
    )
  }

  return (
    <Tabs
      value={view}
      onValueChange={(value) => onViewChange(value as FilesView)}
      className="gap-2"
    >
      <TabsList className="h-7 w-full max-md:h-11">
        <TabsTrigger value="tree" className="text-[11px] max-md:text-sm">
          Tree
        </TabsTrigger>
        <TabsTrigger value="git" className="text-[11px] max-md:text-sm">
          Git
        </TabsTrigger>
      </TabsList>
      <TabsContent value="tree">
        <FileTree directory={directory} selected={selectedFile} onOpen={onOpenFile} />
      </TabsContent>
      <TabsContent value="git">
        <GitPanel
          directory={directory}
          projectID={projectID}
          canonical={canonical}
          commitWindow={commitWindow}
        />
      </TabsContent>
    </Tabs>
  )
}
