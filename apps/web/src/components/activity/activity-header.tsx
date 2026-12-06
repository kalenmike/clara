import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { PulseIcon } from '@phosphor-icons/react'
import { PageShell } from '@/components/layout/page-shell'
import { Tabs, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { ACTIVITY_TABS, type ActivityTab } from './activity-tabs'

/** Shared Activity frame: title, Space context, route-backed Cases/Threads tabs. */
export function ActivityHeader({
  active,
  description,
  actions,
  children,
}: {
  active: ActivityTab
  description: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  const navigate = useNavigate()

  return (
    <PageShell
      title="Activity"
      eyebrow={
        <>
          <PulseIcon className="size-3.5" />
          <span>Space</span>
        </>
      }
      description={description}
      actions={actions}
    >
      <Tabs
        value={active}
        onValueChange={(value) => {
          const tab = ACTIVITY_TABS.find((item) => item.value === value)
          if (tab) navigate(tab.to)
        }}
      >
        <TabsList aria-label="Activity views">
          {ACTIVITY_TABS.map((item) => (
            <TabsTrigger key={item.value} value={item.value}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {children}
    </PageShell>
  )
}
