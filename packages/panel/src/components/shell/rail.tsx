import { BellIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { Fragment } from 'react'
import { PANEL_TABS, type PanelTab, type PanelTabMeta } from '../../lib/tabs.ts'

export type RailBadge = {
  count?: number
  tone?: 'warn' | 'bad'
}

export function Rail({
  active,
  onSelect,
  badges,
}: {
  active: PanelTab
  onSelect: (tab: PanelTab) => void
  badges: Partial<Record<PanelTab, RailBadge>>
}) {
  const primary = PANEL_TABS.filter((tab) => tab.primary)
  const settings = PANEL_TABS.find((tab) => tab.id === 'settings')

  return (
    <nav className="panel-rail" aria-label="Panel views">
      <div className="panel-rail-items">
        {primary.map((item, index) => {
          const previous = primary[index - 1]
          const startsGroup = previous !== undefined && previous.group !== item.group
          return (
            <Fragment key={item.id}>
              {startsGroup ? (
                <div className="panel-rail-separator" role="separator" aria-hidden="true" />
              ) : null}
              <RailItem
                item={item}
                active={active === item.id}
                badge={badges[item.id]}
                onSelect={onSelect}
              />
            </Fragment>
          )
        })}
      </div>
      {settings ? (
        <div className="panel-rail-footer">
          <RailItem
            item={settings}
            active={active === settings.id}
            badge={badges[settings.id]}
            onSelect={onSelect}
          />
        </div>
      ) : null}
    </nav>
  )
}

function RailItem({
  item,
  active,
  badge,
  onSelect,
}: {
  item: PanelTabMeta
  active: boolean
  badge?: RailBadge
  onSelect: (tab: PanelTab) => void
}) {
  // Logs keeps a bell while it holds a notification; every other item keeps its
  // own icon so the rail reads as navigation, not an alert list.
  const Icon = item.id === 'logs' && badge ? BellIcon : item.icon
  const className = [
    'panel-rail-item',
    active ? 'active' : '',
    badge?.tone === 'bad' ? 'bad' : badge?.tone === 'warn' ? 'warn' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <Button
      type="button"
      variant="ghost"
      className={`${className} h-auto justify-start rounded-none font-normal focus-visible:ring-0 active:translate-y-0`}
      aria-current={active ? 'page' : undefined}
      aria-label={item.title}
      title={item.title}
      onClick={() => onSelect(item.id)}
    >
      <span className="panel-rail-icon">
        <Icon size={19} className="size-[1.1875rem]" aria-hidden="true" />
      </span>
      <Text as="span" variant="body" weight="medium" className="panel-rail-label">
        {item.label}
      </Text>
      {badge?.count !== undefined ? (
        <Text as="span" variant="micro" font="mono" tone="muted" className="panel-rail-count">
          {badge.count}
        </Text>
      ) : badge?.tone ? (
        <span className="panel-rail-dot" aria-hidden="true" />
      ) : null}
    </Button>
  )
}
