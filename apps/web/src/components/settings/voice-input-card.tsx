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
import { Text } from '@clara/ui/components/typography'
import { browserProviderInfo } from '@/features/voice/browser-provider'
import { desktopVoiceApps } from '@/features/voice/desktop-provider'
import {
  VoiceError,
  type VoiceMicrophone,
  type VoiceMicrophones,
  type VoiceProvider,
  type VoiceProviderInfo,
} from '@/features/voice/provider'
import { useVoiceSettings, voiceProvider } from '@/features/voice/use-voice-settings'
import { isDesktop } from '@/lib/runtime'

const SYSTEM_DEFAULT = 'system-default'

function failureMessage(cause: unknown): string {
  return (cause instanceof VoiceError ? cause : new VoiceError('unknown')).message
}

export function VoiceInputCard() {
  // The desktop shell reports its dictation apps; a browser has only itself.
  const [choices, setChoices] = useState<VoiceProviderInfo[] | undefined>(() =>
    isDesktop ? undefined : [browserProviderInfo()]
  )

  useEffect(() => {
    if (!isDesktop) return
    let disposed = false
    desktopVoiceApps().then(
      (apps) => {
        if (!disposed) setChoices(apps)
      },
      () => {
        if (!disposed) setChoices([])
      }
    )
    return () => {
      disposed = true
    }
  }, [])

  return (
    <Card id="setting-voice-input">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <MicrophoneIcon className="size-4" /> Voice input
        </CardTitle>
        <CardDescription>
          Add a microphone button to the composer that turns speech into text. It never sends the
          message.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {choices && choices.length > 0 ? (
          <VoiceInputControls choices={choices} />
        ) : (
          <Text variant="caption" tone="muted">
            {choices
              ? 'Voice input is not available on this device. The desktop app needs a supported dictation app, and there is none for this system yet.'
              : 'Looking for dictation apps…'}
          </Text>
        )}
      </CardContent>
    </Card>
  )
}

function VoiceInputControls({ choices }: { choices: VoiceProviderInfo[] }) {
  const { settings, update } = useVoiceSettings()
  const [checking, setChecking] = useState(false)
  const [failure, setFailure] = useState<string>()

  const info =
    choices.find((choice) => choice.id === settings.provider) ??
    choices.find((choice) => choice.installed) ??
    choices[0]
  const provider = voiceProvider(info.id)
  const enabled =
    settings.enabled && settings.provider === info.id && provider?.supported() === true

  const toggle = async (next: boolean) => {
    setFailure(undefined)
    if (!next || !provider) {
      update({ enabled: false })
      return
    }
    setChecking(true)
    try {
      const { microphoneChoice } = await provider.check()
      update({ enabled: true, provider: info.id, microphoneChoice })
    } catch (cause) {
      update({ enabled: false })
      setFailure(failureMessage(cause))
    } finally {
      setChecking(false)
    }
  }

  return (
    <>
      {isDesktop && (
        <div className="space-y-1.5">
          <Label htmlFor="voice-app">Dictation app</Label>
          <Select
            value={info.id}
            disabled={checking}
            onValueChange={(id) => {
              // Another app has to pass its own check first.
              setFailure(undefined)
              update({ provider: id, enabled: false })
            }}
          >
            <SelectTrigger id="voice-app" className="w-full sm:w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {choices.map((choice) => (
                <SelectItem key={choice.id} value={choice.id}>
                  {choice.name}
                  {choice.installed ? '' : ' (not installed)'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <div>
          <Text>Use voice input</Text>
          <Text variant="caption" tone="muted" className="mt-0.5">
            {checking
              ? 'Checking that voice input works…'
              : 'Clara checks that it works here before turning it on.'}
          </Text>
        </div>
        <Switch
          checked={enabled}
          disabled={checking}
          onCheckedChange={(next) => void toggle(next)}
          aria-label="Use voice input"
        />
      </div>

      {failure && (
        <Text
          as="div"
          role="alert"
          variant="caption"
          tone="destructive"
          className="flex items-start gap-2"
        >
          <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
          <Text as="span" variant="inherit">
            Voice input is not available on this device. {failure}
          </Text>
        </Text>
      )}

      {enabled &&
        provider &&
        (settings.microphoneChoice ? (
          <MicrophoneSelect
            key={provider.id}
            provider={provider}
            note={info.microphoneNote}
            saved={settings.microphone}
            onSave={(microphone) => update({ microphone })}
          />
        ) : (
          <Text variant="caption" tone="muted">
            Microphone: this browser always uses the system default. Change it in your system or
            browser settings.
          </Text>
        ))}

      <Text variant="caption" tone="muted">
        {info.privacy} The audio never goes to your Clara hub. This setting stays on this device.
      </Text>
    </>
  )
}

function MicrophoneSelect({
  provider,
  note,
  saved,
  onSave,
}: {
  provider: VoiceProvider
  note?: string
  /** Clara's own choice, for a provider that does not keep one. */
  saved: VoiceMicrophone | null
  onSave: (microphone: VoiceMicrophone | null) => void
}) {
  const [microphones, setMicrophones] = useState<VoiceMicrophones>()
  const [failure, setFailure] = useState<string>()

  useEffect(() => {
    let disposed = false
    const load = () => {
      provider.microphones().then(
        (found) => {
          if (!disposed) setMicrophones(found)
        },
        (cause: unknown) => {
          if (disposed) return
          setMicrophones({ items: [] })
          setFailure(failureMessage(cause))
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

  const items = microphones?.items ?? []
  const selected = provider.selectMicrophone ? (microphones?.selected ?? null) : saved
  const listed = selected !== null && items.some((microphone) => microphone.id === selected.id)
  // A dictation app can name its choice differently from its device list, so
  // only Clara's own choice can be called disconnected.
  const missing = selected !== null && !listed && microphones && !provider.selectMicrophone

  const select = async (id: string) => {
    const microphone = items.find((item) => item.id === id) ?? null
    setFailure(undefined)
    if (!provider.selectMicrophone) {
      onSave(microphone)
      return
    }
    try {
      await provider.selectMicrophone(microphone)
      setMicrophones(await provider.microphones())
    } catch (cause) {
      setFailure(failureMessage(cause))
    }
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor="voice-microphone">Microphone</Label>
      <Select value={selected?.id ?? SYSTEM_DEFAULT} onValueChange={(id) => void select(id)}>
        <SelectTrigger id="voice-microphone" className="w-full sm:w-72">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SYSTEM_DEFAULT}>System default</SelectItem>
          {selected && !listed && (
            <SelectItem value={selected.id} disabled>
              {selected.label}
              {missing ? ' (not connected)' : ''}
            </SelectItem>
          )}
          {items.map((microphone) => (
            <SelectItem key={microphone.id} value={microphone.id}>
              {microphone.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {note && (
        <Text variant="caption" tone="muted">
          {note}
        </Text>
      )}
      {failure && (
        <Text role="alert" variant="caption" tone="destructive">
          {failure}
        </Text>
      )}
    </div>
  )
}
