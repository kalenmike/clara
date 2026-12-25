import { useEffect, useState } from 'react'
import { WarningCircleIcon, WaveformIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Label } from '@clara/ui/components/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Slider } from '@clara/ui/components/slider'
import { Switch } from '@clara/ui/components/switch'
import { useVoiceSettings } from '@/features/voice/use-voice-settings'
import { validateWakeCapabilities, type WakeThreshold } from '@/features/wake/provider'
import { useWake } from '@/features/wake/use-wake'
import { resolveWakeSelection } from '@/features/wake/wake-selection'
import { DEFAULT_WAKE_BACKEND } from '@/features/wake/wake-settings'
import { isDesktop } from '@/lib/runtime'

const WAKE_SERVICES = [{ id: DEFAULT_WAKE_BACKEND, name: 'Blab' }]

function serviceOptions(backend: string) {
  if (WAKE_SERVICES.some((service) => service.id === backend)) return WAKE_SERVICES
  return [...WAKE_SERVICES, { id: backend, name: backend }]
}

export function WakeWordCard() {
  return (
    <Card id="setting-wake-word">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <WaveformIcon className="size-4" /> Wake word
        </CardTitle>
        <CardDescription>
          Start voice input by saying a wake word, without reaching for the microphone.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isDesktop ? (
          <WakeWordControls />
        ) : (
          <p className="text-xs text-muted-foreground">
            Wake word is not available on this device. It is available in the desktop app.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function WakeWordControls() {
  const wake = useWake()
  const { refresh } = wake
  const wakeEnabled = wake.settings.enabled
  const wakeBackend = wake.settings.backend
  const { settings: voiceSettings, provider: voiceProvider } = useVoiceSettings()

  useEffect(() => {
    if (!isDesktop || wakeEnabled) return
    void refresh()
  }, [refresh, wakeBackend, wakeEnabled])

  const voiceInputReady =
    voiceSettings.enabled && voiceProvider !== undefined && voiceProvider.supported()
  const capabilities = wake.capabilities
  const resolution = capabilities ? resolveWakeSelection(wake.settings, capabilities) : undefined
  const capabilityProblem = capabilities
    ? validateWakeCapabilities(capabilities, { checkVoiceInput: voiceInputReady })
    : undefined
  const missingCapabilities = capabilities === undefined
  const wakeReady = !missingCapabilities && capabilityProblem === undefined
  const enabled = wake.settings.enabled
  const checking = wake.checking
  const displayError = wake.error ?? (voiceInputReady ? capabilityProblem : undefined)
  const switchDisabled = checking || (enabled ? !voiceInputReady : !voiceInputReady || !wakeReady)

  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="wake-service">Wake service</Label>
        <Select
          value={wake.settings.backend}
          disabled={checking}
          onValueChange={(id) => void wake.changeBackend(id)}
        >
          <SelectTrigger id="wake-service" className="w-full sm:w-72">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {serviceOptions(wake.settings.backend).map((service) => (
              <SelectItem key={service.id} value={service.id}>
                {service.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {!voiceInputReady && (
        <p role="status" className="text-xs text-muted-foreground">
          Voice input must be enabled first. Turn on voice input above and let its check pass before
          using wake word.
        </p>
      )}

      <div id="setting-wake-word-enabled" className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm">Use wake word</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {checking
              ? 'Checking that wake word works…'
              : 'Clara checks Blab and voice input before turning it on.'}
          </p>
        </div>
        <Switch
          checked={enabled && voiceInputReady}
          disabled={switchDisabled}
          onCheckedChange={(next) => {
            if (next) void wake.enable()
            else wake.disable()
          }}
          aria-label="Use wake word"
        />
      </div>

      <div id="setting-wake-word-auto-send" className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm">Send automatically after wake dictation</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Send when silence ends speech started by the wake word. Only a fresh draft with no
            attachments is sent; manual voice input always stays in the draft.
          </p>
        </div>
        <Switch
          checked={wake.settings.autoSend}
          disabled={!enabled || checking}
          onCheckedChange={wake.changeAutoSend}
          aria-label="Send automatically after wake dictation"
        />
      </div>

      {enabled && wake.phase === 'listening' && (
        <p role="status" className="text-xs text-muted-foreground">
          Listening for the wake word on this device.
        </p>
      )}
      {enabled && wake.phase === 'paused' && (
        <p role="status" className="text-xs text-muted-foreground">
          Wake word paused while voice input is active.
        </p>
      )}
      {enabled && wake.phase === 'monitoring' && (
        <p role="status" className="text-xs text-muted-foreground">
          Monitoring for speech to finish voice input.
        </p>
      )}
      {enabled && wake.phase === 'starting' && (
        <p role="status" className="text-xs text-muted-foreground">
          Starting wake listening…
        </p>
      )}

      {displayError && (
        <div className="flex items-start justify-between gap-3">
          <div role="alert" className="flex items-start gap-2 text-xs text-destructive">
            <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>{displayError.message}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void wake.retry()}
            disabled={checking}
          >
            Retry
          </Button>
        </div>
      )}

      {capabilities && resolution ? (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="wake-model">Wake model</Label>
            <Select
              value={resolution.model}
              disabled={checking || capabilities.models.length === 0}
              onValueChange={(model) => void wake.changeModel(model)}
            >
              <SelectTrigger id="wake-model" className="w-full sm:w-72">
                <SelectValue placeholder="Choose a wake model" />
              </SelectTrigger>
              <SelectContent>
                {capabilities.models.map((model) => (
                  <SelectItem key={model.id} value={model.id}>
                    {model.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {capabilities.models.length === 0 && (
              <p className="text-xs text-muted-foreground">Blab offers no wake word models.</p>
            )}
            {resolution.modelFallback && (
              <p role="status" className="text-xs text-muted-foreground">
                Your saved wake model isn&apos;t available. Using {resolution.model} instead.
              </p>
            )}
          </div>

          <ThresholdControl
            threshold={capabilities.threshold}
            value={resolution.threshold}
            adjusted={resolution.thresholdAdjusted}
            disabled={checking}
            onCommit={(value) => void wake.changeThreshold(value)}
          />
        </div>
      ) : (
        !displayError && (
          <p className="text-xs text-muted-foreground">
            {checking || missingCapabilities
              ? 'Checking wake word support on this device…'
              : 'Wake word support has not been checked yet.'}
          </p>
        )
      )}

      <p className="text-[11px] text-muted-foreground">
        The microphone is used locally only while Clara is listening for the wake word. Audio stays
        on this computer; your Clara hub and relay never receive it. This setting stays on this
        device.
      </p>
    </>
  )
}

function ThresholdControl({
  threshold,
  value,
  adjusted,
  disabled,
  onCommit,
}: {
  threshold: WakeThreshold
  value: number
  adjusted: boolean
  disabled: boolean
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])

  const min = Math.min(threshold.min, threshold.max)
  const max = Math.max(threshold.min, threshold.max)
  const span = max - min
  const percent = span > 0 ? Math.round(((draft - min) / span) * 100) : 0
  const fromPercent = (next: number) => min + (next / 100) * span

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="wake-threshold">Threshold</Label>
        <span className="text-[11px] tabular-nums text-muted-foreground">{draft.toFixed(2)}</span>
      </div>
      <Slider
        id="wake-threshold"
        value={[percent]}
        min={0}
        max={100}
        step={1}
        disabled={disabled || span <= 0}
        onValueChange={([next]) => {
          if (typeof next === 'number') setDraft(fromPercent(next))
        }}
        onValueCommit={([next]) => {
          if (typeof next !== 'number') return
          onCommit(Number(fromPercent(next).toFixed(3)))
        }}
        aria-label="Wake threshold"
      />
      {adjusted && (
        <p role="status" className="text-xs text-muted-foreground">
          Your saved threshold was adjusted to fit Blab&apos;s range.
        </p>
      )}
    </div>
  )
}
