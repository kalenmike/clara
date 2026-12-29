import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import type { LabTab } from '../lib/settings'
import { Icon, type IconName } from './Icon'

interface NavItem {
  id: LabTab
  label: string
  icon: IconName
  count?: number
  warn?: boolean
}

export function Sidebar({
  tab,
  onTab,
  workCount,
  callCount,
  setupIssues,
}: {
  tab: LabTab
  onTab: (tab: LabTab) => void
  workCount: number
  callCount: number
  setupIssues: number
}) {
  const primary: NavItem[] = [
    { id: 'pipeline', label: 'Review', icon: 'review' },
    { id: 'runs', label: 'Runs', icon: 'runs', count: workCount },
    { id: 'traffic', label: 'Traffic', icon: 'traffic', count: callCount },
    { id: 'console', label: 'Console', icon: 'console' },
  ]

  return (
    <nav className="rail" aria-label="Clara Lab views">
      <Text as="div" variant="inherit" font="mono" className="rail-brand" aria-hidden="true">
        C
      </Text>
      <div className="rail-items">
        {primary.map((item) => (
          <RailItem key={item.id} item={item} active={tab === item.id} onSelect={onTab} />
        ))}
      </div>
      <div className="rail-footer">
        <RailItem
          item={{
            id: 'settings',
            label: 'Settings',
            icon: 'settings',
            count: setupIssues || undefined,
            warn: setupIssues > 0,
          }}
          active={tab === 'settings'}
          onSelect={onTab}
        />
      </div>
    </nav>
  )
}

function RailItem({
  item,
  active,
  onSelect,
}: {
  item: NavItem
  active: boolean
  onSelect: (tab: LabTab) => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={`rail-item ${active ? 'active' : ''} ${item.warn ? 'warn' : ''}`}
      aria-current={active ? 'page' : undefined}
      title={item.label}
      onClick={() => onSelect(item.id)}
    >
      <span className="rail-icon">
        <Icon name={item.icon} size={19} />
      </span>
      <Text as="span" variant="inherit" weight="semibold" overline className="rail-label">
        {item.label}
      </Text>
      {item.count ? (
        <Text as="span" variant="inherit" font="mono" className="rail-count">
          {item.count}
        </Text>
      ) : null}
    </Button>
  )
}
