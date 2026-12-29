import type { ClaraThread } from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { useSnoozeThread } from '@/features/threads/use-threads'

/** Snooze a thread, or remove its snooze, and report the result. */
export function useToggleThreadSnooze(thread: ClaraThread) {
  const snooze = useSnoozeThread()
  const snoozed = isSnoozedThread(thread)

  const toggle = () =>
    snooze.mutate(
      { thread, snoozed: !snoozed },
      {
        onSuccess: () => toast.success(snoozed ? 'Thread unsnoozed' : 'Thread snoozed'),
        onError: () =>
          toast.error(snoozed ? 'Could not unsnooze the thread' : 'Could not snooze the thread'),
      }
    )

  return { snoozed, pending: snooze.isPending, toggle }
}
