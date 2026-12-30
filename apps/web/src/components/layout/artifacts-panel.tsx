import { CLARA_ARTIFACT_MAX_BYTES, type ClaraArtifact, type ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { cn } from '@clara/ui/lib/utils'
import { List, ListItem, Text } from '@clara/ui/components/typography'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { SidebarSection } from '@clara/ui/patterns/sidebar-section'
import {
  ArrowsClockwiseIcon,
  CopyIcon,
  DotsThreeIcon,
  DownloadSimpleIcon,
  FileIcon,
  FileTextIcon,
  ImageIcon,
  LinkIcon,
  PackageIcon,
} from '@phosphor-icons/react'
import { GitPanelMessage } from '@/components/layout/git-panel-parts'
import { artifactFolder, artifactKind } from '@/features/files/artifacts'
import { useArtifactActions, useArtifacts } from '@/features/files/use-artifacts'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { errorMessage } from '@/lib/errors'
import { formatCompactAge, formatDateTime } from '@/lib/format'

const ACTION = 'size-6 shrink-0 text-muted-foreground max-md:size-11'

/** Files the thread made outside its project; absent when the adapter cannot find them. */
export function ArtifactsPanel({
  thread,
  selectedID,
  onOpen,
}: {
  thread: ClaraThread | undefined
  selectedID?: string
  onOpen: (artifactID: string) => void
}) {
  const [open, setOpen] = usePersistentAccordion('artifacts')
  const { supported, query } = useArtifacts(thread)
  if (!thread || !supported) return null
  const artifacts = query.data?.data ?? []

  return (
    <SidebarSection
      aria-label="Artifacts"
      title="Artifacts"
      icon={<PackageIcon />}
      open={open}
      onOpenChange={setOpen}
      meta={
        artifacts.length > 0 ? (
          <Text as="span" variant="caption" tone="muted" className="tabular-nums">
            {artifacts.length}
            {query.data?.truncated && '+'}
          </Text>
        ) : undefined
      }
      actions={
        open ? (
          <Button
            variant="ghost"
            size="icon"
            className={ACTION}
            onClick={() => void query.refetch()}
            title="Refresh artifacts"
          >
            <ArrowsClockwiseIcon className="size-3.5 max-md:size-5" />
            <span className="sr-only">Refresh artifacts</span>
          </Button>
        ) : undefined
      }
      contentPadding="none"
      contentClassName="px-1.5 pt-1 pb-3"
    >
      {artifacts.length > 0 ? (
        <List plain>
          {artifacts.map((artifact) => (
            <ArtifactRow
              key={artifact.id}
              threadID={thread.id}
              artifact={artifact}
              selected={artifact.id === selectedID}
              onOpen={onOpen}
            />
          ))}
        </List>
      ) : query.isError ? (
        <GitPanelMessage
          title="Could not load artifacts"
          description={errorMessage(query.error)}
          action={
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Retry
            </Button>
          }
        />
      ) : query.isPending ? (
        <Text variant="caption" tone="muted" className="px-1.5">
          Loading…
        </Text>
      ) : (
        <EmptyState
          icon={<PackageIcon />}
          title="No artifacts yet"
          description="Files the agent makes show here."
          className="mx-1.5"
        />
      )}
    </SidebarSection>
  )
}

const ICONS = { text: FileTextIcon, image: ImageIcon, unknown: FileIcon, download: FileIcon }

function ArtifactRow({
  threadID,
  artifact,
  selected,
  onOpen,
}: {
  threadID: string
  artifact: ClaraArtifact
  selected: boolean
  onOpen: (artifactID: string) => void
}) {
  const { copyPath, copyContents, download } = useArtifactActions(threadID)
  const kind = artifactKind(artifact)
  const Icon = ICONS[kind]
  const tooLarge = artifact.size > CLARA_ARTIFACT_MAX_BYTES

  return (
    <ListItem
      className={cn(
        'flex items-center rounded-control',
        selected ? 'state-selected' : 'hover:state-hover'
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        data-navigation-item=""
        onClick={() =>
          kind === 'download' && !tooLarge ? void download(artifact) : onOpen(artifact.id)
        }
        aria-current={selected || undefined}
        title={`${artifact.path}\n${formatDateTime(artifact.modified)}`}
        className="flex h-auto min-w-0 flex-1 items-center justify-start gap-2 rounded-control px-1.5 py-1 text-left font-normal hover:bg-none! max-md:min-h-11"
      >
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <Text as="span" variant="inherit" className="block truncate">
            {artifact.name}
          </Text>
          <Text as="span" variant="micro" tone="muted" className="block truncate">
            {artifactFolder(artifact.path)}
          </Text>
        </span>
        <Text as="span" variant="micro" tone="muted" className="shrink-0 tabular-nums">
          {formatCompactAge(artifact.modified)}
        </Text>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className={ACTION}>
            <DotsThreeIcon className="size-4 max-md:size-5" />
            <span className="sr-only">Actions for {artifact.name}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {(kind === 'text' || kind === 'image') && (
            <DropdownMenuItem disabled={tooLarge} onSelect={() => void copyContents(artifact)}>
              <CopyIcon /> {kind === 'image' ? 'Copy image' : 'Copy contents'}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => void copyPath(artifact)}>
            <LinkIcon /> Copy path
          </DropdownMenuItem>
          <DropdownMenuItem disabled={tooLarge} onSelect={() => void download(artifact)}>
            <DownloadSimpleIcon /> Download
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </ListItem>
  )
}
