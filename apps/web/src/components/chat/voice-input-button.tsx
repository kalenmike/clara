import { MicrophoneIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { cn } from '@clara/ui/lib/utils'
import type { DictationInput, DictationPhase } from '@/features/voice/use-dictation'
import { voiceShortcutLabel } from '@/features/voice/voice-shortcut'

/** Push to talk: hold to dictate, or tap once to start and again to finish. */
export function VoiceInputButton({
  phase,
  onInput,
}: {
  phase: DictationPhase
  onInput: (input: DictationInput) => void
}) {
  const listening = phase === 'listening'
  const waiting = phase === 'starting' || phase === 'finishing'
  const hints: Record<DictationPhase, string> = {
    idle: `Hold to talk and send, or tap to start and stop (${voiceShortcutLabel()})`,
    starting: 'Starting the microphone…',
    listening: 'Listening…',
    finishing: 'Finishing…',
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-pressed={phase !== 'idle'}
          className={cn(
            'size-10 shrink-0 touch-none select-none [-webkit-touch-callout:none] md:size-8',
            listening &&
              'bg-destructive/15 text-destructive hover:bg-destructive/20 hover:text-destructive'
          )}
          // Keep focus, and the phone keyboard, wherever they already are.
          onMouseDown={(event) => event.preventDefault()}
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return
            event.currentTarget.setPointerCapture(event.pointerId)
            onInput({ type: 'press' })
          }}
          onPointerUp={(event) => {
            if (event.isPrimary) onInput({ type: 'release' })
          }}
          onPointerCancel={(event) => {
            if (event.isPrimary) onInput({ type: 'interrupt' })
          }}
          onKeyDown={(event) => {
            // A held key repeats its click and would toggle over and over.
            if (event.repeat) event.preventDefault()
          }}
          onClick={(event) => {
            // Pointer presses are handled above; only keyboards and assistive
            // technology produce a click without a pointer.
            if (event.detail === 0) onInput({ type: 'toggle' })
          }}
        >
          {waiting ? (
            <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent md:size-3.5" />
          ) : (
            <MicrophoneIcon
              weight={listening ? 'fill' : 'regular'}
              className={cn('size-4 md:size-3.5', listening && 'motion-safe:animate-pulse')}
            />
          )}
          <span className="sr-only">Voice input</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{hints[phase]}</TooltipContent>
    </Tooltip>
  )
}
