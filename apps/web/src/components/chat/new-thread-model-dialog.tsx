import { useMemo } from 'react'
import type { ClaraHarnessConnection, ClaraProjectWorkspace } from '@clara/api-contract'
import {
  HarnessModelDialog,
  type HarnessModelSelection,
} from '@/components/chat/harness-model-dialog'
import { isWorkspaceStartable } from '@/features/projects/project-workspaces'

export function NewThreadModelDialog({
  open,
  onOpenChange,
  directory,
  workspaces,
  harnesses,
  onStart,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  directory: string
  workspaces: readonly ClaraProjectWorkspace[]
  harnesses: readonly ClaraHarnessConnection[]
  onStart: (workspace: ClaraProjectWorkspace, selection: HarnessModelSelection) => void
}) {
  const candidates = useMemo(
    () => workspaces.filter((workspace) => isWorkspaceStartable(workspace)),
    [workspaces]
  )
  const allowedHarnessIDs = useMemo(
    () => new Set(candidates.map((workspace) => workspace.harnessID)),
    [candidates]
  )
  const connections = useMemo(() => {
    const known = new Map(harnesses.map((harness) => [harness.harnessID, harness]))
    for (const workspace of candidates) {
      if (known.has(workspace.harnessID)) continue
      known.set(workspace.harnessID, {
        harnessID: workspace.harnessID,
        kind: workspace.harnessKind,
        label: workspace.harnessLabel,
        online: workspace.online,
        capabilities: {},
        ...(workspace.harnessHost ? { host: workspace.harnessHost } : {}),
      })
    }
    return [...known.values()]
  }, [candidates, harnesses])
  const modelHarnesses = useMemo(
    () =>
      connections.filter((harness) => harness.online && allowedHarnessIDs.has(harness.harnessID)),
    [allowedHarnessIDs, connections]
  )

  return (
    <HarnessModelDialog
      open={open}
      onOpenChange={onOpenChange}
      harnesses={connections}
      modelHarnesses={modelHarnesses}
      allowedHarnessIDs={allowedHarnessIDs}
      title="Start a new thread"
      description={`Choose a harness and model for ${directory}.`}
      emptyMessage={
        modelHarnesses.length === 0
          ? 'No active harness can open this directory.'
          : 'No models found.'
      }
      onSelect={(selection) => {
        const workspace = candidates.find(
          (candidate) => candidate.harnessID === selection.harnessID
        )
        if (!workspace) return
        onStart(workspace, selection)
        onOpenChange(false)
      }}
    />
  )
}
