import { TrayIcon } from '@phosphor-icons/react'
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
import {
  ATTENTION_DIM_DURATIONS_MS,
  attentionDimDurationLabel,
  parseAttentionDimDuration,
} from '@/features/threads/attention-dim'
import { useAttentionDimDuration } from '@/features/threads/use-attention-dim'

export function AttentionDimCard() {
  const { durationMs, setDurationMs } = useAttentionDimDuration()

  return (
    <Card id="setting-attention-dimming">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <TrayIcon className="size-4" /> Attention dimming
        </CardTitle>
        <CardDescription>
          Fade older Attention threads in the sidebar. This changes only how they appear; threads
          are not snoozed or archived.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="attention-dim-duration">Dim Attention threads after</Label>
          <Select
            value={String(durationMs)}
            onValueChange={(value) => {
              const next = parseAttentionDimDuration(value)
              if (next !== null) setDurationMs(next)
            }}
          >
            <SelectTrigger
              id="attention-dim-duration"
              className="w-full sm:w-72"
              aria-label="Dim Attention threads after"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">{attentionDimDurationLabel(0)}</SelectItem>
              {ATTENTION_DIM_DURATIONS_MS.map((duration) => (
                <SelectItem key={duration} value={String(duration)}>
                  {attentionDimDurationLabel(duration)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  )
}
