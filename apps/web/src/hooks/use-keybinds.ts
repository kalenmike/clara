import { useEffect, useRef } from 'react'
import { useLeaderCommands } from '@/features/shortcuts/use-leader-commands'

type KeybindActions = {
  onNewThread?: () => void
  onThreadInfo?: () => void
  onOpenFiles?: () => void
  onOpenGit?: () => void
  onToggleTerminal?: () => void
  onToggleMessages?: () => void
  onCompact?: () => void
  onCopyReply?: () => void
  onOpenModels?: () => void
  onOpenAgents?: () => void
  onCycleVariant?: () => void
  onTogglePanel?: () => void
}

/**
 * Thread-screen leader commands plus the direct variant shortcut. The leader
 * listener itself is app-wide; this hook only supplies the handlers available
 * while the chat screen is mounted.
 */
export function useKeybinds(actions: KeybindActions) {
  useLeaderCommands({
    'new-thread': actions.onNewThread,
    'model-picker': actions.onOpenModels,
    'agent-settings': actions.onOpenAgents,
    compact: actions.onCompact,
    'thread-info': actions.onThreadInfo,
    files: actions.onOpenFiles,
    git: actions.onOpenGit,
    'tool-calls': actions.onToggleTerminal,
    messages: actions.onToggleMessages,
    'copy-reply': actions.onCopyReply,
    'toggle-panel': actions.onTogglePanel,
  })

  const cycleRef = useRef(actions.onCycleVariant)
  cycleRef.current = actions.onCycleVariant

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 't') {
        event.preventDefault()
        cycleRef.current?.()
      }
    }

    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
}
