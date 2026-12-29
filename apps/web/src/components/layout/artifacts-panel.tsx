import { CLARA_ARTIFACT_MAX_BYTES, type ClaraArtifact, type ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { cn } from '@clara/ui/lib/utils'
import { List, ListItem, Text } from '@clara/ui/components/typography'
import {
  ArrowsClockwiseIcon,
  CaretRightIcon,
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
    <section aria-label="Artifacts" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center transition-colors hover:state-hover">
          <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 px-3 py-2 text-xs font-medium">
            <CaretRightIcon
              className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
            />
            <PackageIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span>Artifacts</span>
            {artifacts.length > 0 && (
              <Text as="span" size="tiny" tone="muted" className="ml-auto tabular-nums">
                {artifacts.length}
                {query.data?.truncated && '+'}
              </Text>
            )}
          </CollapsibleTrigger>
          {open && (
            <Button
              variant="ghost"
              size="icon"
              className={cn(ACTION, 'mr-1.5')}
              onClick={() => void query.refetch()}
              title="Refresh artifacts"
            >
              <ArrowsClockwiseIcon className="size-3.5 max-md:size-5" />
              <span className="sr-only">Refresh artifacts</span>
            </Button>
          )}
        </div>
        <CollapsibleContent className="px-1.5 pt-1 pb-3">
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
          ) : (
            <Text size="tiny" tone="muted" className="px-1.5">
              {query.isPending
                ? 'Loading…'
                : 'No artifacts yet. Files the agent makes outside the project show here.'}
            </Text>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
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
        'flex items-center rounded-md',
        selected ? 'state-selected' : 'hover:state-hover'
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() =>
          kind === 'download' && !tooLarge ? void download(artifact) : onOpen(artifact.id)
        }
        aria-current={selected || undefined}
        title={`${artifact.path}\n${formatDateTime(artifact.modified)}`}
        className="flex h-auto min-w-0 flex-1 items-center justify-start gap-2 rounded-md px-1.5 py-1 text-left text-[11px] font-normal hover:bg-none! max-md:min-h-11 max-md:text-sm"
      >
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <Text as="span" size="inherit" className="block truncate">
            {artifact.name}
          </Text>
          <Text as="span" size="micro" tone="muted" className="block truncate">
            {artifactFolder(artifact.path)}
          </Text>
        </span>
        <Text as="span" size="micro" tone="muted" className="shrink-0 tabular-nums">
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
