import { StatusBadge, type StatusTone } from './status-badge'

const tones: { tone: StatusTone; label: string }[] = [
  { tone: 'neutral', label: 'Idle' },
  { tone: 'success', label: 'Online' },
  { tone: 'warning', label: 'Degraded' },
  { tone: 'danger', label: 'Offline' },
  { tone: 'info', label: 'Syncing' },
]

export default function StatusBadgeDemo() {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {tones.map(({ tone, label }) => (
          <StatusBadge key={tone} tone={tone}>
            {label}
          </StatusBadge>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {tones.map(({ tone, label }) => (
          <StatusBadge key={tone} tone={tone} dot={false}>
            {label}
          </StatusBadge>
        ))}
      </div>
    </div>
  )
}
