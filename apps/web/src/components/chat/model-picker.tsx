import { useMemo } from 'react'
import { Check, SlidersHorizontal } from 'lucide-react'
import type {
  ClaraHarnessConnection,
  ClaraProjectWorkspace,
  ClaraSession,
} from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { HarnessIcon } from '@/components/harness/harness-icon'
import {
  HarnessModelDialog,
  type HarnessModelSelection,
} from '@/components/chat/harness-model-dialog'
import { useHarnesses, useProject } from '@/features/projects/use-projects'
import { directoryStartableWorkspaces } from '@/features/projects/project-workspaces'
import { useModels } from '@/features/catalog/use-catalog'
import { useSwitchModel } from '@/features/chat/use-chat'
import { harnessConnectionsForWorkspaces } from '@/features/models/harness-models'
import { sessionModelState } from '@/features/models/session-model'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { isModelVisible } from '@/features/models/visibility'
import { cn } from '@clara/ui/lib/utils'

function sessionHarness(
  harnesses: readonly ClaraHarnessConnection[],
  harnessID: string | undefined
): ClaraHarnessConnection | undefined {
  if (!harnessID) return undefined
  return (
    harnesses.find((harness) => harness.harnessID === harnessID) ?? {
      harnessID,
      kind: '',
      label: harnessID,
      online: false,
      capabilities: {},
    }
  )
}

export function ModelPicker({
  session,
  harnessID,
  allowHarnessChange = false,
  onSwitchDraftWorkspace,
  open,
  onOpenChange,
}: {
  session: ClaraSession | undefined
  /** The session's harness, so the picker stays locked to that adapter. */
  harnessID?: string
  /** An unsent, unsaved draft may move to another harness in its directory. */
  allowHarnessChange?: boolean
  onSwitchDraftWorkspace?: (
    workspace: ClaraProjectWorkspace,
    selection: HarnessModelSelection
  ) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const modelsQuery = useModels(harnessID)
  const harnessesQuery = useHarnesses()
  const { project } = useProject(allowHarnessChange ? session?.projectID : undefined)
  const switchModel = useSwitchModel(session?.id ?? '')
  const { visibility, isModelHidden } = useModelVisibility(harnessID)
  const models = useMemo(
    () => (modelsQuery.data ?? []).filter((model) => isModelVisible(model, visibility)),
    [modelsQuery.data, visibility]
  )
  const currentModel = models.find(
    (model) =>
      model.modelID === session?.model?.id && model.providerID === session?.model?.providerID
  )
  const storedModelHidden = Boolean(
    session?.model && isModelHidden(session.model.providerID, session.model.id)
  )
  const needsModel =
    session != null && sessionModelState(session.model, storedModelHidden) !== 'ready'
  const harness = sessionHarness(harnessesQuery.data ?? [], harnessID)
  const sessionHarnesses = harness ? [harness] : []
  const sessionDirectory = session?.location.directory
  const draftWorkspaces = useMemo(
    () => (allowHarnessChange ? directoryStartableWorkspaces(project, sessionDirectory) : []),
    [allowHarnessChange, project, sessionDirectory]
  )
  const draftConnections = useMemo(
    () => harnessConnectionsForWorkspaces(draftWorkspaces, harnessesQuery.data ?? []),
    [draftWorkspaces, harnessesQuery.data]
  )
  const canChangeHarness =
    allowHarnessChange && draftWorkspaces.length > 0 && onSwitchDraftWorkspace != null
  const allowedHarnessIDs = useMemo(
    () =>
      new Set(
        canChangeHarness
          ? draftWorkspaces.map((workspace) => workspace.harnessID)
          : harnessID
            ? [harnessID]
            : []
      ),
    [canChangeHarness, draftWorkspaces, harnessID]
  )
  const dialogHarnesses = useMemo(() => {
    const known = new Map(
      (harnessesQuery.data ?? []).map((connection) => [connection.harnessID, connection])
    )
    if (canChangeHarness) {
      for (const connection of draftConnections) {
        if (!known.has(connection.harnessID)) known.set(connection.harnessID, connection)
      }
    } else if (harness && !known.has(harness.harnessID)) {
      known.set(harness.harnessID, harness)
    }
    return [...known.values()]
  }, [canChangeHarness, draftConnections, harness, harnessesQuery.data])
  const modelHarnesses = canChangeHarness
    ? draftConnections.filter((connection) => connection.online)
    : sessionHarnesses

  const modelLabel = needsModel
    ? 'Set Model'
    : (currentModel?.name ?? session?.model?.id ?? 'default')
  const title = needsModel
    ? 'Choose a model before sending'
    : currentModel
      ? `${currentModel.providerID}/${currentModel.modelID}`
      : undefined

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onOpenChange(true)}
        title={title}
        className={cn(
          'h-10 w-10 max-w-10 min-w-0 shrink justify-center gap-0 px-0 text-sm sm:h-8 sm:w-auto sm:max-w-56 sm:justify-start sm:gap-1.5 sm:px-2.5 sm:text-xs',
          needsModel && 'text-destructive hover:text-destructive'
        )}
      >
        <HarnessIcon
          kind={harness?.kind}
          className={cn('text-muted-foreground max-md:size-5', needsModel && 'text-destructive')}
        />
        <span className="truncate text-xs max-md:sr-only">{modelLabel}</span>
      </Button>
      <HarnessModelDialog
        open={open}
        onOpenChange={onOpenChange}
        harnesses={dialogHarnesses}
        modelHarnesses={modelHarnesses}
        allowedHarnessIDs={allowedHarnessIDs}
        selectedKind={harness?.kind || undefined}
        lockKind={canChangeHarness ? undefined : harness?.kind || undefined}
        current={{
          harnessID,
          providerID: session?.model?.providerID,
          modelID: session?.model?.id,
        }}
        title={canChangeHarness ? 'Switch harness or model' : 'Switch model'}
        description={
          canChangeHarness
            ? 'Change the harness or model until this draft is sent or saved.'
            : needsModel
              ? storedModelHidden
                ? 'The current model is hidden. Pick a visible model to continue.'
                : 'No model is set for this session. Pick one before sending.'
              : undefined
        }
        emptyMessage={
          models.length === 0 ? 'No visible models. Enable one in Settings → Models.' : undefined
        }
        onSelect={(selection) => {
          if (selection.harnessID !== harnessID) {
            const workspace = draftWorkspaces.find(
              (candidate) => candidate.harnessID === selection.harnessID
            )
            if (workspace && onSwitchDraftWorkspace) {
              onSwitchDraftWorkspace(workspace, selection)
              onOpenChange(false)
            }
            return
          }
          switchModel.mutate(
            {
              id: selection.modelID,
              providerID: selection.providerID,
            },
            { onSuccess: () => onOpenChange(false) }
          )
        }}
      />
    </>
  )
}

export function VariantPicker({
  session,
  harnessID,
}: {
  session: ClaraSession | undefined
  harnessID?: string
}) {
  const modelsQuery = useModels(harnessID)
  const { visibility } = useModelVisibility(harnessID)
  const switchModel = useSwitchModel(session?.id ?? '')
  const currentModel = (modelsQuery.data ?? [])
    .filter((model) => isModelVisible(model, visibility))
    .find(
      (model) =>
        model.modelID === session?.model?.id && model.providerID === session?.model?.providerID
    )

  if (!currentModel || currentModel.variants.length === 0) return null

  const current = session?.model?.variant ?? 'default'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-10 w-10 max-w-10 min-w-0 shrink justify-center gap-0 px-0 text-sm text-muted-foreground sm:h-7 sm:w-auto sm:max-w-36 sm:justify-start sm:gap-1 sm:px-2.5 sm:text-[11px]"
        >
          <SlidersHorizontal className="size-5 sm:size-3" />
          <span className="truncate max-md:sr-only">{current}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Variant</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {currentModel.variants.map((variant) => (
          <DropdownMenuItem
            key={variant.id}
            onSelect={() =>
              switchModel.mutate({
                id: currentModel.modelID,
                providerID: currentModel.providerID,
                variant: variant.id === 'default' ? undefined : variant.id,
              })
            }
          >
            {variant.id}
            {variant.id === current && <Check className="ml-auto size-3.5" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
