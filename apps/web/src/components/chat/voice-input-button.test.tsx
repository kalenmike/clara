import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import type { DictationPhase } from '@/features/voice/use-dictation'
import { VoiceInputButton } from './voice-input-button'

function render(phase: DictationPhase) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <VoiceInputButton phase={phase} onInput={vi.fn()} />
    </TooltipProvider>
  )
}

describe('VoiceInputButton', () => {
  it('reports whether voice input is running', () => {
    expect(render('idle')).toContain('aria-pressed="false"')
    expect(render('listening')).toContain('aria-pressed="true"')
    expect(render('listening')).toContain('motion-safe:animate-pulse')
    expect(render('finishing')).toContain('animate-spin')
  })
})
