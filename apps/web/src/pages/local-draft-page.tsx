import { useCallback, useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import type { ClaraProjectLocation, ClaraThread } from '@clara/api-contract'
import { ArrowLeftIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { ChatHeader } from '@/components/chat/chat-header'
import { ComposerPanel } from '@/components/chat/composer-panel'
import { DraftThreadView } from '@/components/chat/draft-thread-view'
import type { DraftSettings } from '@/components/chat/model-picker'
import { ThreadDock } from '@/components/layout/thread-dock'
import { useComposer } from '@/features/chat/composer-provider'
import { useVerbosity } from '@/features/chat/use-verbosity'
import { HarnessScopeProvider } from '@/features/harness/harness-scope'
import { setStartFallback } from '@/features/projects/start-fallback-store'
import {
  localDraftModeFromStaged,
  localDraftToThread,
  readLocalDraft,
  updateLocalDraft,
} from '@/features/threads/local-drafts'
import type { ChatComposeState } from '@/features/threads/use-start-thread'
import { useLocalDraft } from '@/features/threads/use-local-drafts'
import { readDraft, saveLastLocation, saveLastProject } from '@/lib/storage'
import { SETTINGS_SPACES_PATH, settingsSpacePath } from '@/lib/routes'

/**
 * The local-only draft screen. No hub thread exists until the first send or
 * explicit saved-draft action; text and settings live in this browser only.
 */
export function LocalDraftPage() {
  const { spaceId, threadId } = useParams<{ spaceId: string; threadId: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const localDraft = useLocalDraft(threadId)
  const { verbosity, setLevel: setVerbosityLevel } = useVerbosity()
  const { open, clearStaged, stagedFor } = useComposer()
  const handledCompose = useRef<string | null>(null)
  const composeState = location.state as ChatComposeState | null
  const clearComposeState = useCallback(() => {
    navigate(location.pathname, { replace: true })
  }, [location.pathname, navigate])

  useEffect(() => {
    if (!composeState?.compose || !threadId) return
    if (handledCompose.current === location.key) return
    handledCompose.current = location.key
    if (composeState.resetStaged) clearStaged(threadId)
    open({
      target: { threadID: threadId, spaceID: spaceId },
      text: composeState.draftText,
      files: composeState.draftFiles,
    })
    clearComposeState()
  }, [clearComposeState, clearStaged, composeState, location.key, open, spaceId, threadId])

  const switchDraftLocation = useCallback(
    (source: ClaraThread, targetLocation: ClaraProjectLocation, selection?: DraftSettings) => {
      const current = readLocalDraft(source.id)
      if (!current) return
      const sameHarness = current.harnessID === targetLocation.harnessID
      const pending = stagedFor(source.id)
      const model = selection?.model ?? (sameHarness ? (pending.model ?? current.model) : undefined)
      const mode = selection?.mode
        ? localDraftModeFromStaged(selection.mode)
        : pending.mode
          ? localDraftModeFromStaged(pending.mode)
          : sameHarness
            ? current.mode
            : undefined
      const agent = selection
        ? undefined
        : sameHarness
          ? (pending.agent ?? current.agent)
          : undefined
      updateLocalDraft(current.id, {
        spaceID: spaceId ?? current.spaceID,
        projectID: targetLocation.projectID,
        locationID: targetLocation.id,
        harnessID: targetLocation.harnessID,
        directory: targetLocation.canonical ?? targetLocation.directory,
        harnessProjectID: targetLocation.harnessProjectIDs[0] ?? targetLocation.projectID,
        model,
        mode,
        agent,
      })
      clearStaged(current.id)
      setStartFallback(current.id, null)
      if (spaceId) {
        saveLastProject(spaceId, targetLocation.projectID)
        saveLastLocation(targetLocation.projectID, targetLocation.id)
      }
    },
    [clearStaged, spaceId, stagedFor]
  )

  if (!threadId || !localDraft) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <Text as="p" weight="medium">
          Draft not found
        </Text>
        <Text as="p" variant="caption" tone="muted" className="max-w-sm">
          This local draft is no longer stored in this browser.
        </Text>
        <Button asChild variant="outline" size="sm">
          <Link to={spaceId ? settingsSpacePath(spaceId) : SETTINGS_SPACES_PATH}>
            <ArrowLeftIcon className="size-4" /> Back to threads
          </Link>
        </Button>
      </div>
    )
  }

  const thread = localDraftToThread(localDraft)
  const hasDraft = readDraft(threadId).trim().length > 0

  return (
    <HarnessScopeProvider harnessID={localDraft.harnessID}>
      <ThreadDock>
        <div className="relative flex min-h-0 flex-1 flex-col">
          <ChatHeader
            thread={thread}
            spaceID={spaceId}
            active={false}
            infoOpen={false}
            onToggleInfo={() => undefined}
            onFind={() => undefined}
            canFind={false}
            allCollapsed={false}
            canToggleAll={false}
            onToggleAll={() => undefined}
            verbosity={verbosity}
            onSetVerbosity={setVerbosityLevel}
          />
          <div className="flex min-h-0 flex-1 flex-col">
            <DraftThreadView hasDraft={hasDraft} />
          </div>
          <ComposerPanel
            harnessID={localDraft.harnessID}
            onSwitchDraftLocation={switchDraftLocation}
          />
        </div>
      </ThreadDock>
    </HarnessScopeProvider>
  )
}
