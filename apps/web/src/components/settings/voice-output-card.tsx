import { useEffect, useState } from 'react'
import { PlayIcon, SpeakerHighIcon, StopIcon, WarningCircleIcon } from '@phosphor-icons/react'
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
import { toVoiceOutputError } from '@/features/voice-output/provider'
import { PREVIEW_PHRASE } from '@/features/voice-output/voice-output-controller'
import { useVoiceOutput } from '@/features/voice-output/use-voice-output'
import type { VoiceOutputSelection } from '@/features/voice-output/voice-output-settings'
import { isDesktop } from '@/lib/runtime'

function failureMessage(cause: unknown): string {
  return toVoiceOutputError(cause).message
}

export function VoiceOutputCard() {
  return (
    <Card id="setting-voice-output">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <SpeakerHighIcon className="size-4" /> Voice output
        </CardTitle>
        <CardDescription>
          Read assistant replies aloud with a speech service on this device.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isDesktop ? (
          <VoiceOutputControls />
        ) : (
          <p className="text-xs text-muted-foreground">
            Voice output is not available on this device. It is available in the desktop app.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function VoiceOutputControls() {
  const {
    settings,
    updateSettings,
    backends,
    backendsLoaded,
    backendsLoading,
    backendsError,
    checking,
    capabilities,
    checkError,
    available,
    resolution,
    previewActive,
    speak,
    stop,
    check,
    loadBackends,
  } = useVoiceOutput()
  const [failure, setFailure] = useState<string>()

  useEffect(() => {
    void loadBackends().catch(() => {})
  }, [loadBackends])

  const selectedBackend = backends.find((backend) => backend.id === settings.backend)

  useEffect(() => {
    if (!settings.enabled || checking || !checkError) return
    updateSettings({ enabled: false })
    setFailure(checkError.message)
  }, [checkError, checking, settings.enabled, updateSettings])

  const toggle = async (next: boolean) => {
    setFailure(undefined)
    if (!next) {
      updateSettings({ enabled: false })
      stop()
      return
    }
    try {
      await check(settings.backend)
      updateSettings({ enabled: true })
    } catch (cause) {
      updateSettings({ enabled: false })
      setFailure(failureMessage(cause))
    }
  }

  const retry = async () => {
    setFailure(undefined)
    try {
      await check(settings.backend)
    } catch (cause) {
      setFailure(failureMessage(cause))
    }
  }

  const preview = async () => {
    setFailure(undefined)
    if (previewActive) {
      stop()
      return
    }
    if (!capabilities) {
      try {
        await check(settings.backend)
      } catch (cause) {
        setFailure(failureMessage(cause))
        return
      }
    }
    speak(PREVIEW_PHRASE, {
      kind: 'preview',
      onError: (error) => setFailure(error.message),
    })
  }

  const saveSelection = (patch: Partial<VoiceOutputSelection>) => {
    if (!resolution) return
    updateSettings({
      selected: {
        ...settings.selected,
        [settings.backend]: {
          voice: patch.voice ?? resolution.voice,
          speed: patch.speed ?? resolution.speed,
        },
      },
    })
  }

  const errorText = failure ?? checkError?.message ?? backendsError?.message
  const voiceLabel =
    capabilities?.voices.find((voice) => voice.id === resolution?.voice)?.name ?? resolution?.voice
  const selectedVoice = resolution?.voice ?? ''

  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="voice-output-backend">Speech service</Label>
        <Select
          value={settings.backend}
          disabled={checking || backendsLoading}
          onValueChange={(id) => {
            setFailure(undefined)
            stop()
            updateSettings({ backend: id, enabled: false })
          }}
        >
          <SelectTrigger id="voice-output-backend" className="w-full sm:w-72">
            <SelectValue
              placeholder={
                backendsLoaded
                  ? backends.length > 0
                    ? 'Choose a speech service'
                    : 'No speech service available'
                  : 'Looking for speech services…'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {backends.map((backend) => (
              <SelectItem key={backend.id} value={backend.id}>
                {backend.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {selectedBackend?.description && (
          <p className="text-xs text-muted-foreground">{selectedBackend.description}</p>
        )}
        {backendsLoaded && backends.length === 0 && (
          <p className="text-xs text-muted-foreground">
            No speech service is available in this build.
          </p>
        )}
      </div>

      <div id="setting-voice-output-enabled" className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm">Use voice output</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {checking
              ? 'Checking that voice output works…'
              : 'Clara checks that the speech service works here before turning it on.'}
          </p>
        </div>
        <Switch
          checked={available}
          disabled={checking || (backendsLoaded && backends.length === 0)}
          onCheckedChange={(next) => void toggle(next)}
          aria-label="Use voice output"
        />
      </div>

      {errorText && (
        <div className="flex items-start justify-between gap-3">
          <div role="alert" className="flex items-start gap-2 text-xs text-destructive">
            <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>{errorText}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void retry()}
            disabled={checking}
          >
            Retry
          </Button>
        </div>
      )}

      {capabilities && resolution && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="voice-output-voice">Voice</Label>
            <Select
              value={selectedVoice}
              disabled={checking || capabilities.voices.length === 0}
              onValueChange={(voice) => saveSelection({ voice })}
            >
              <SelectTrigger id="voice-output-voice" className="w-full sm:w-72">
                <SelectValue placeholder="Choose a voice" />
              </SelectTrigger>
              <SelectContent>
                {capabilities.voices.map((voice) => (
                  <SelectItem key={voice.id} value={voice.id}>
                    {voice.language ? `${voice.name} (${voice.language})` : voice.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {capabilities.voices.length === 0 && (
              <p className="text-xs text-muted-foreground">This speech service offers no voices.</p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="voice-output-speed">Speed</Label>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {resolution.speed.toFixed(2)}×
              </span>
            </div>
            <Slider
              id="voice-output-speed"
              value={[Math.round(resolution.speed * 100)]}
              min={Math.round(capabilities.speed.min * 100)}
              max={Math.round(capabilities.speed.max * 100)}
              step={5}
              disabled={checking}
              onValueChange={([value]) => {
                if (typeof value !== 'number') return
                saveSelection({ speed: value / 100 })
              }}
              aria-label="Speech speed"
            />
          </div>

          {(resolution.voiceFallback || resolution.speedAdjusted) && (
            <p role="status" className="text-xs text-muted-foreground">
              Your saved voice or speed isn&apos;t available. Using {voiceLabel ?? selectedVoice} at{' '}
              {resolution.speed.toFixed(2)}× instead.
            </p>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm">Always speak response</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Read new assistant replies aloud when they finish in the thread you are viewing.
          </p>
        </div>
        <Switch
          checked={settings.alwaysSpeak}
          disabled={!available}
          onCheckedChange={(next) => {
            updateSettings({ alwaysSpeak: next })
            if (!next) stop()
          }}
          aria-label="Always speak response"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={previewActive}
          disabled={checking && !previewActive}
          onClick={() => void preview()}
        >
          {previewActive ? (
            <StopIcon weight="fill" className="size-3.5" />
          ) : (
            <PlayIcon weight="fill" className="size-3.5" />
          )}
          {previewActive ? 'Stop' : 'Preview voice'}
        </Button>
        <p className="text-xs text-muted-foreground">
          Hear the current voice and speed. The phrase is &ldquo;{PREVIEW_PHRASE}&rdquo;.
        </p>
      </div>

      <p className="text-[11px] text-muted-foreground">
        {selectedBackend?.name ?? 'The speech service'} runs on this device. Audio never goes to
        your Clara hub. This setting stays on this device.
      </p>
    </>
  )
}
