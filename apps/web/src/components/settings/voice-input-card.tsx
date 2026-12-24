import { useEffect, useState } from 'react'
import { MicrophoneIcon, WarningCircleIcon } from '@phosphor-icons/react'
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
import { Switch } from '@clara/ui/components/switch'
import { VoiceError, type VoiceMicrophone, type VoiceProvider } from '@/features/voice/provider'
import { useVoiceSettings } from '@/features/voice/use-voice-settings'

const SYSTEM_DEFAULT = 'system-default'

export function VoiceInputCard() {
  const { settings, provider, update } = useVoiceSettings()
  const [checking, setChecking] = useState(false)
  const [failure, setFailure] = useState<string>()

  if (!provider) return null

  const enabled = settings.enabled && provider.supported()

  const toggle = async (next: boolean) => {
    setFailure(undefined)
    if (!next) {
      update({ enabled: false })
      return
    }
    setChecking(true)
    try {
      const { microphoneChoice } = await provider.check()
      update({ enabled: true, microphoneChoice })
    } catch (cause) {
      update({ enabled: false })
      setFailure((cause instanceof VoiceError ? cause : new VoiceError('unknown')).message)
    } finally {
      setChecking(false)
    }
  }

  return (
    <Card id="setting-voice-input">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <MicrophoneIcon className="size-4" /> Voice input
        </CardTitle>
        <CardDescription>
          Add a microphone button to the composer that turns speech into text. It never sends the
          message.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm">Use voice input</div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {checking
                ? 'Checking the microphone and speech recognition…'
                : 'Clara checks that it works here before turning it on.'}
            </p>
          </div>
          <Switch
            checked={enabled}
            disabled={checking}
            onCheckedChange={(next) => void toggle(next)}
            aria-label="Use voice input"
          />
        </div>

        {failure && (
          <div role="alert" className="flex items-start gap-2 text-xs text-destructive">
            <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>Voice input is not available on this device. {failure}</span>
          </div>
        )}

        {enabled &&
          (settings.microphoneChoice ? (
            <MicrophoneSelect
              provider={provider}
              selected={settings.microphone}
              onSelect={(microphone) => update({ microphone })}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Microphone: this browser always uses the system default. Change it in your system or
              browser settings.
            </p>
          ))}

        <p className="text-[11px] text-muted-foreground">
          {provider.privacy()} The audio never goes to your Clara hub. This setting stays on this
          device.
        </p>
      </CardContent>
    </Card>
  )
}

function MicrophoneSelect({
  provider,
  selected,
  onSelect,
}: {
  provider: VoiceProvider
  selected: VoiceMicrophone | null
  onSelect: (microphone: VoiceMicrophone | null) => void
}) {
  const [microphones, setMicrophones] = useState<VoiceMicrophone[]>()

  useEffect(() => {
    let disposed = false
    const load = () => {
      provider.microphones().then(
        (found) => {
          if (!disposed) setMicrophones(found)
        },
        () => {
          if (!disposed) setMicrophones([])
        }
      )
    }
    load()
    navigator.mediaDevices?.addEventListener?.('devicechange', load)
    return () => {
      disposed = true
      navigator.mediaDevices?.removeEventListener?.('devicechange', load)
    }
  }, [provider])

  const missing =
    selected && microphones && !microphones.some((microphone) => microphone.id === selected.id)

  return (
    <div className="space-y-1.5">
      <Label htmlFor="voice-microphone">Microphone</Label>
      <Select
        value={selected?.id ?? SYSTEM_DEFAULT}
        onValueChange={(id) =>
          onSelect(microphones?.find((microphone) => microphone.id === id) ?? null)
        }
      >
        <SelectTrigger id="voice-microphone" className="w-full sm:w-72">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SYSTEM_DEFAULT}>System default</SelectItem>
          {selected && (missing || !microphones) && (
            <SelectItem value={selected.id} disabled>
              {selected.label}
              {missing ? ' (not connected)' : ''}
            </SelectItem>
          )}
          {microphones?.map((microphone) => (
            <SelectItem key={microphone.id} value={microphone.id}>
              {microphone.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
