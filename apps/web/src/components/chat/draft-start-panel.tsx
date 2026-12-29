import { useState } from 'react'

import { toast } from '@clara/ui/components/sonner'
import { RequestCard } from '@/components/chat/request-card'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { isLocationRecoveryError } from '@/features/chat/location-recovery'
import { claraEventMetadata } from '@/features/chat/system-events'
import { useSendSynthetic } from '@/features/chat/use-chat'
import { SpinnerIcon, PlayIcon } from '@phosphor-icons/react'

export function DraftStartPanel({ threadID, count }: { threadID: string; count: number }) {
  const sendSynthetic = useSendSynthetic(threadID)
  const [starting, setStarting] = useState(false)
  const pending = starting || sendSynthetic.isPending

  const start = async () => {
    if (pending) return
    setStarting(true)
    try {
      await sendSynthetic.mutateAsync({
        text:
          count === 1
            ? 'The user approved the saved draft. Start working on it.'
            : 'The user approved the saved drafts. Start working on them.',
        description:
          count === 1
            ? 'User confirmed. Starting saved draft.'
            : `User confirmed. Starting ${count} saved drafts.`,
        metadata: claraEventMetadata(
          'draft-start',
          count === 1 ? 'Confirmed. Start saved draft.' : `Confirmed. Start ${count} saved drafts.`
        ),
        delivery: 'steer',
        resume: true,
      })
    } catch (cause) {
      setStarting(false)
      if (isLocationRecoveryError(cause)) return
      toast.error('Could not start the draft. Try again.')
    }
  }

  return (
    <div data-rain="none" className="shrink-0 border-b bg-primary/5 p-2 md:p-3">
      <RequestCard
        title={count === 1 ? 'Draft saved' : `${count} drafts saved`}
        icon={PlayIcon}
        tone="primary"
      >
        <Text as="p" size="tiny" tone="muted">
          Start when you&apos;re ready to let the agent work on {count === 1 ? 'it' : 'them'}.
        </Text>
        <div className="mt-3">
          <Button
            size="sm"
            className="h-7 gap-1 text-xs max-md:h-11 max-md:px-3 max-md:text-sm"
            onClick={() => void start()}
            disabled={pending}
          >
            {pending ? (
              <SpinnerIcon className="size-3.5 animate-spin max-md:size-5" />
            ) : (
              <PlayIcon className="size-3.5 max-md:size-5" />
            )}
            Start
          </Button>
        </div>
      </RequestCard>
    </div>
  )
}
