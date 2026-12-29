import { useEffect, useState } from 'react'
import type { VoiceSpeechOutput } from '@clara/api-contract'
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
import { Text } from '@clara/ui/components/typography'
import { toVoiceOutputError } from '@/features/voice-output/provider'
import { warmSpeechAudioContext } from '@/features/voice-output/speech-player'
import {
  PREVIEW_PHRASE,
  voiceOutputPlaybackError,
} from '@/features/voice-output/voice-output-controller'
import { useVoiceOutput } from '@/features/voice-output/use-voice-output'
import type { VoiceOutputSelection } from '@/features/voice-output/voice-output-settings'

function failureMessage(cause: unknown): string {
  return toVoiceOutputError(cause).message
}

function playbackLabel(output: VoiceSpeechOutput): string {
  return output === 'device' ? 'Speech service device' : 'This device'
}

function playbackDescription(output: VoiceSpeechOutput): string {
  return output === 'device'
    ? 'Plays on the computer running the speech service; no audio is streamed. Choose this when Clara and the speech service run on the same computer.'
    : 'Streams speech audio from the hub to this browser or app.'
}

export function VoiceOutputCard() {
  return (
    <Card id="setting-voice-output">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <SpeakerHighIcon className="size-4" /> Voice output
        </CardTitle>
        <CardDescription>
          Read assistant replies aloud with the speech service on your Clara hub.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <VoiceOutputControls />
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
    playback,
    playbackError,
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
    if (backendsLoaded) return
    void loadBackends().catch(() => {})
  }, [backendsLoaded, loadBackends])

  const problemMessage = checkError?.message ?? playbackError?.message

  useEffect(() => {
    if (!settings.enabled || checking || !problemMessage) return
    updateSettings({ enabled: false })
    setFailure(problemMessage)
  }, [checking, problemMessage, settings.enabled, updateSettings])

  const toggle = async (next: boolean) => {
    setFailure(undefined)
    if (next) warmSpeechAudioContext()
    if (!next) {
      updateSettings({ enabled: false })
      stop()
      return
    }
    try {
      const checked = await check()
      const blocked = voiceOutputPlaybackError(settings.output, checked)
      if (blocked) {
        updateSettings({ enabled: false })
        setFailure(blocked.message)
        return
      }
      updateSettings({ enabled: true })
    } catch (cause) {
      updateSettings({ enabled: false })
      setFailure(failureMessage(cause))
    }
  }

  const retry = async () => {
    setFailure(undefined)
    try {
      const checked = await check()
      const blocked = voiceOutputPlaybackError(settings.output, checked)
      if (blocked) {
        setFailure(blocked.message)
      }
    } catch (cause) {
      setFailure(failureMessage(cause))
    }
  }

  const preview = async () => {
    setFailure(undefined)
    if (!previewActive) warmSpeechAudioContext()
    if (previewActive) {
      stop()
      return
    }
    let checked = capabilities
    if (!checked) {
      try {
        checked = await check()
      } catch (cause) {
        setFailure(failureMessage(cause))
        return
      }
    }
    const blocked = voiceOutputPlaybackError(settings.output, checked)
    if (blocked) {
      setFailure(blocked.message)
      return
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

  const errorText =
    failure ?? checkError?.message ?? playbackError?.message ?? backendsError?.message
  const service = capabilities?.backend ?? backends[0]
  const effectiveOutput = playback?.output ?? settings.output
  const voiceLabel =
    capabilities?.voices.find((voice) => voice.id === resolution?.voice)?.name ?? resolution?.voice
  const selectedVoice = resolution?.voice ?? ''

  return (
    <>
      <div className="space-y-1">
        <Text>Speech service</Text>
        {service ? (
          <>
            <Text variant="caption" tone="muted">
              {service.name}
              {service.version ? ` ${service.version}` : ''}
            </Text>
            {service.description && (
              <Text variant="caption" tone="muted">
                {service.description}
              </Text>
            )}
          </>
        ) : (
          <Text variant="caption" tone="muted">
            {backendsLoading
              ? 'Looking for the hub’s speech service…'
              : 'The hub defines the speech service.'}
          </Text>
        )}
      </div>

      <div id="setting-voice-output-enabled" className="flex items-center justify-between gap-4">
        <div>
          <Text>Use voice output</Text>
          <Text variant="caption" tone="muted" className="mt-0.5">
            {checking
              ? 'Checking the hub’s speech service…'
              : 'Clara checks the hub’s speech service before turning voice output on.'}
          </Text>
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
          <Text
            as="div"
            role="alert"
            variant="caption"
            tone="destructive"
            className="flex items-start gap-2"
          >
            <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
            <Text as="span" variant="inherit">
              {errorText}
            </Text>
          </Text>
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
            <Label htmlFor="voice-output-playback">Playback</Label>
            <Select
              value={effectiveOutput}
              disabled={checking || capabilities.outputs.length === 0}
              onValueChange={(value) => {
                if (value !== 'device' && value !== 'stream') return
                setFailure(undefined)
                stop()
                updateSettings({ output: value })
              }}
            >
              <SelectTrigger id="voice-output-playback" className="w-full sm:w-72">
                <SelectValue placeholder="Choose playback" />
              </SelectTrigger>
              <SelectContent>
                {capabilities.outputs.includes('stream') && (
                  <SelectItem value="stream">This device</SelectItem>
                )}
                {capabilities.outputs.includes('device') && (
                  <SelectItem value="device">Speech service device</SelectItem>
                )}
              </SelectContent>
            </Select>
            <Text variant="caption" tone="muted">
              {playbackDescription(effectiveOutput)}
            </Text>
            {playback?.outputFallback && (
              <Text role="status" variant="caption" tone="muted">
                Your saved playback option isn&apos;t offered by the hub. Using{' '}
                {playbackLabel(effectiveOutput)} instead.
              </Text>
            )}
          </div>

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
              <Text variant="caption" tone="muted">
                The speech service offers no voices.
              </Text>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="voice-output-speed">Speed</Label>
              <Text as="span" variant="caption" tone="muted" className="tabular-nums">
                {resolution.speed.toFixed(2)}×
              </Text>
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
            <Text role="status" variant="caption" tone="muted">
              Your saved voice or speed isn&apos;t available. Using {voiceLabel ?? selectedVoice} at{' '}
              {resolution.speed.toFixed(2)}× instead.
            </Text>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <div>
          <Text>Always speak response</Text>
          <Text variant="caption" tone="muted" className="mt-0.5">
            Read new assistant replies aloud when they finish in the thread you are viewing.
          </Text>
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
        <Text variant="caption" tone="muted">
          Hear the current voice, speed, and playback. The phrase is &ldquo;{PREVIEW_PHRASE}&rdquo;.
        </Text>
      </div>

      <Text variant="caption" tone="muted">
        Voice output uses the speech service configured on your Clara hub. With This device
        playback, audio streams from the hub to this browser or app. With Speech service device,
        audio plays on the computer running the speech service and is never streamed. This setting
        is stored only in this browser or app.
      </Text>
    </>
  )
}
