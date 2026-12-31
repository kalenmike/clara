import { useEffect, useRef, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import type { NotificationAlertState } from '@clara/sdk'
import type { ClaraThread } from '@clara/api-contract'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { getThreadInfo } from '@/features/threads/thread-cache'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import type { AttentionKind } from '@/features/notifications/attention'
import {
  readNotificationPermission,
  shouldShowLimitResetNotification,
  showDesktopNotification,
  showLimitResetNotification,
} from '@/features/notifications/notifier'
import {
  focusMainWindow,
  subscribeNativeNotificationActions,
} from '@/features/notifications/native'
import {
  loadThreadAttention,
  isSubagentRun,
  resolveSpaceID,
} from '@/features/notifications/thread-attention'
import { isPushActive } from '@clara/sdk/browser'
import { isAutomationThread } from '@/features/threads/thread-automation'
import { useOrchestratorMode } from '@/features/orchestration/use-orchestrator-mode'
import { readNotificationSettings } from '@/features/notifications/settings'
import { ensureSoundUnlock, playAttentionSound } from '@/features/notifications/sounds'
import { useClaraConnection } from '@clara/sdk-react'
import { useClaraEvents } from '@clara/sdk-react'

/** Wait for the server to persist the last message before classifying a run. */
const EVALUATE_DELAY_MS = 750
/** Suppress the same state twice for a thread when events overlap. */
const ALERT_COOLDOWN_MS = 5_000
const BODY_DETAIL_MAX = 180

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { client, control } = useClaraConnection()
  const { active: orchestratorMode } = useOrchestratorMode()
  const { subscribe } = useClaraEvents()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const seenLimitResetTags = useRef(new Set<string>())

  // The desktop shell routes native notification clicks through the plugin.
  // Register before the provider can raise an alert so the plugin reports it.
  useEffect(() => {
    return subscribeNativeNotificationActions((action) => {
      void focusMainWindow()
      if (action.url) navigate(action.url)
    })
  }, [navigate])

  useEffect(() => {
    if (!control) return
    let disposed = false

    const handleLimitReset = async (alert: NotificationAlertState) => {
      if (disposed) return
      if (seenLimitResetTags.current.has(alert.tag)) return

      const pushActive = await isPushActive()
      if (disposed) return
      if (
        !shouldShowLimitResetNotification({
          tag: alert.tag,
          seenTags: seenLimitResetTags.current,
          desktop: readNotificationSettings().desktop,
          permission: readNotificationPermission(),
          pushActive,
        })
      ) {
        return
      }

      await showLimitResetNotification({
        title: alert.title,
        body: alert.body,
        url: alert.url,
        tag: alert.tag,
        onOpen: () => {
          navigate(alert.url || '/')
        },
      })
    }

    const unsubscribe = control.subscribeNotification((alert) => {
      void handleLimitReset(alert)
    })

    return () => {
      disposed = true
      unsubscribe()
    }
  }, [control, navigate])

  useEffect(() => {
    if (!client) return
    ensureSoundUnlock()

    const lastAlert = new Map<string, { kind: AttentionKind; at: number }>()
    const timers = new Map<string, number>()
    const interrupted = new Set<string>()
    let disposed = false

    const claimAlert = (threadID: string, kind: AttentionKind) => {
      const previous = lastAlert.get(threadID)
      const now = Date.now()
      if (previous && previous.kind === kind && now - previous.at < ALERT_COOLDOWN_MS) {
        return false
      }
      lastAlert.set(threadID, { kind, at: now })
      return true
    }

    const viewingThread = (threadID: string) => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return false
      const match = /\/t\/([^/]+)\/?$/.exec(window.location.pathname)
      return match?.[1] === threadID
    }

    const notify = async (
      threadID: string,
      kind: AttentionKind,
      detail?: string,
      known?: ClaraThread
    ) => {
      if (disposed) return
      try {
        if (!claimAlert(threadID, kind)) return
        if (viewingThread(threadID)) return

        let thread = known
        if (!thread) {
          try {
            thread = await getThreadInfo(client, queryClient, threadID)
          } catch {
            return
          }
        }
        if (disposed || isArchivedThread(thread) || isSnoozedThread(thread)) return
        if (orchestratorMode && isAutomationThread(thread)) return
        if (isSubagentRun(thread)) return
        if (disposed) return

        const settings = readNotificationSettings()
        const pushActive = await isPushActive()
        const visible = document.visibilityState === 'visible'

        // A visible tab owns its alert. A hidden tab leaves delivery and sound
        // to the service worker push.
        if (settings.sounds && settings.soundKinds[kind] && (!pushActive || visible)) {
          playAttentionSound(kind, settings.volume)
        }

        if (!settings.desktop || readNotificationPermission() !== 'granted') return
        if (pushActive && !visible) return

        const spaceID = await resolveSpaceID(client, queryClient, thread).catch(() => null)
        if (disposed) return
        const url = spaceID ? `/s/${spaceID}/t/${thread.id}` : '/'

        await showDesktopNotification({
          kind,
          threadID,
          body: attentionBody(kind, thread.title, detail),
          url,
          onOpen: () => {
            if (spaceID) navigate(url)
          },
        })
      } catch {
        // Alerts are best effort; the sidebar remains the source of truth.
      }
    }

    const evaluate = async (threadID: string) => {
      if (disposed) return
      if (interrupted.delete(threadID)) return

      try {
        const attention = await loadThreadAttention(client, queryClient, threadID)
        if (!attention || disposed) return
        await notify(threadID, attention.kind, undefined, attention.thread)
      } catch {
        // Notification work is best effort; the sidebar still shows the state.
      }
    }

    const scheduleEvaluation = (threadID: string) => {
      const existing = timers.get(threadID)
      if (existing) window.clearTimeout(existing)
      timers.set(
        threadID,
        window.setTimeout(() => {
          timers.delete(threadID)
          void evaluate(threadID)
        }, EVALUATE_DELAY_MS)
      )
    }

    const unsubscribe = subscribe((event) => {
      switch (event.type) {
        case 'permission.asked':
          void notify(event.data.threadID, 'question', event.data.message ?? event.data.action)
          return

        case 'form.created':
          void notify(event.data.form.threadID, 'question', event.data.form.title)
          return

        case 'thread.execution.failed':
          void notify(event.data.threadID, 'error', event.data.error.message)
          return

        case 'thread.execution.interrupted':
          interrupted.add(event.data.threadID)
          return

        case 'thread.execution.started': {
          interrupted.delete(event.data.threadID)
          const pending = timers.get(event.data.threadID)
          if (pending) {
            window.clearTimeout(pending)
            timers.delete(event.data.threadID)
          }
          return
        }

        case 'thread.execution.succeeded':
        case 'thread.idle':
          scheduleEvaluation(event.data.threadID)
          return
      }
    })

    return () => {
      disposed = true
      unsubscribe()
      for (const timer of timers.values()) window.clearTimeout(timer)
    }
  }, [client, orchestratorMode, subscribe, queryClient, navigate])

  return <>{children}</>
}

function attentionBody(kind: AttentionKind, title: string | undefined, detail?: string): string {
  const name = title?.trim() || 'Untitled thread'
  const suffix = detail?.trim() ? `: ${clip(detail)}` : '.'

  switch (kind) {
    case 'review':
      return `Agent finished “${name}” — ready for review.`
    case 'question':
      return `Agent is waiting on you in “${name}”${suffix}`
    case 'plan':
      return `Plan is ready in “${name}” — start work or adjust it.`
    case 'error':
      return `Run failed in “${name}”${suffix}`
  }
}

function clip(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > BODY_DETAIL_MAX ? `${clean.slice(0, BODY_DETAIL_MAX - 1)}…` : clean
}
