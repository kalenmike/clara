import { Button } from '../components/button'
import { Badge } from '../components/badge'
import { Text } from '../components/typography'
import {
  ArrowsClockwiseIcon,
  ChatTextIcon,
  FolderSimpleIcon,
  GitBranchIcon,
  NotepadIcon,
  PlusIcon,
} from '@phosphor-icons/react'
import { SidebarSection } from './sidebar-section'

export default function SidebarSectionDemo() {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="overflow-hidden rounded-lg border border-border">
        <SidebarSection
          title="Git"
          icon={<GitBranchIcon />}
          meta={
            <Text as="span" size="tiny" tone="muted">
              3 changes
            </Text>
          }
          actions={
            <Button variant="ghost" size="icon-xs" aria-label="Refresh git">
              <ArrowsClockwiseIcon />
            </Button>
          }
          defaultOpen
        >
          <Text as="div" size="tiny" tone="muted">
            Changes and recent commits for this thread.
          </Text>
        </SidebarSection>
        <SidebarSection
          title="Notes"
          icon={<NotepadIcon />}
          meta={
            <Badge variant="secondary">
              <Text as="span" size="nano">
                Saved
              </Text>
            </Badge>
          }
        >
          <Text as="div" size="tiny" tone="muted">
            Only for you. Notes are not sent to the agent.
          </Text>
        </SidebarSection>
        <SidebarSection title="Links" icon={<ChatTextIcon />} meta="4">
          <Text as="div" size="tiny" tone="muted">
            External links shared in this thread.
          </Text>
        </SidebarSection>
      </div>

      <div className="grid content-start gap-4">
        <div className="rounded-lg border border-border bg-sidebar/40 p-2">
          <SidebarSection
            variant="sidebar"
            title="Spaces"
            defaultOpen
            actions={
              <Button variant="ghost" size="icon-xs" aria-label="Choose spaces">
                <PlusIcon />
              </Button>
            }
          >
            <Text as="div" size="tiny" tone="muted" className="px-2 pb-2">
              Active spaces in the sidebar.
            </Text>
          </SidebarSection>
        </div>
        <SidebarSection
          variant="group"
          title="Clara"
          icon={<FolderSimpleIcon />}
          meta={
            <Text as="span" size="micro" tone="muted" weight="medium">
              2
            </Text>
          }
          actions={
            <Button variant="ghost" size="icon-xs" aria-label="New thread">
              <PlusIcon />
            </Button>
          }
          defaultOpen
        >
          <Text as="div" size="tiny" tone="muted" className="px-2 py-1">
            Threads grouped by project.
          </Text>
        </SidebarSection>
        <SidebarSection variant="nested" title="Details" defaultOpen>
          <Text as="div" size="tiny" tone="muted" className="pl-4">
            Nested disclosure content.
          </Text>
        </SidebarSection>
      </div>
    </div>
  )
}
