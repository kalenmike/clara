import type { ReactNode } from 'react'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { toggleTrackClasses, type ToggleState } from '../lib/toggle-accent.ts'

export type { ToggleState }

export function Muted({ children }: { children: ReactNode }) {
  return (
    <Text as="span" tone="muted">
      {children}
    </Text>
  )
}

export function SourceTag({ source }: { source: string }) {
  return (
    <Badge
      variant="outline"
      size="micro"
      className="rounded-control px-1.5 py-0.5 font-medium tracking-wide uppercase"
    >
      {source}
    </Badge>
  )
}

/** Right-aligned preview link that closes an overview card. */
export function CardLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <div className="flex justify-end px-(--card-spacing)">
      <Button type="button" variant="link" size="xs" className="h-auto p-0" onClick={onClick}>
        {children}
      </Button>
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  state = checked ? 'on' : 'off',
  disabled = false,
  stopped = false,
  title,
}: {
  checked: boolean
  onChange: () => void
  label: string
  state?: ToggleState
  disabled?: boolean
  /** Redden an enabled switch while connections are off. */
  stopped?: boolean
  title?: string
}) {
  return (
    <Switch
      checked={checked}
      onCheckedChange={onChange}
      aria-label={label}
      title={title}
      disabled={disabled}
      className={toggleTrackClasses(state, stopped)}
    />
  )
}
