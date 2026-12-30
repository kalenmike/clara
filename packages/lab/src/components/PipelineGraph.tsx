import { useEffect, useMemo, useRef, useState } from 'react'
import {
  RobotIcon,
  StackIcon,
  CheckCircleIcon,
  CircleDashedIcon,
  ClockIcon,
  CircleNotchIcon,
  ArrowsOutIcon,
  MinusCircleIcon,
  ArrowCounterClockwiseIcon,
  TerminalWindowIcon,
  ShareNetworkIcon,
  FlowArrowIcon,
  WrenchIcon,
  XCircleIcon,
  MagnifyingGlassPlusIcon,
  MagnifyingGlassMinusIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import {
  buildReviewLayout,
  type NodeModelInfo,
  type ReviewEdge,
  type ReviewNode,
  type ReviewNodeKind,
} from '../lib/graph'
import { nodeStatusTone, type RunNodeTone } from '../lib/run-graph'
import type { CompiledNode, PackageEntryInfo } from '../types'

const KIND_STYLE: Record<
  ReviewNodeKind,
  { icon: typeof RobotIcon; label: string; accent: string; border: string; glow: string }
> = {
  pipeline: {
    icon: FlowArrowIcon,
    label: 'Pipeline',
    accent: 'text-violet-500 dark:text-violet-400',
    border: 'border-violet-500/45 bg-violet-500/[0.06]',
    glow: 'shadow-violet-500/20',
  },
  wrapper: {
    icon: WrenchIcon,
    label: 'Wrapper',
    accent: 'text-amber-500 dark:text-amber-400',
    border: 'border-amber-500/45 bg-amber-500/[0.06]',
    glow: 'shadow-amber-500/20',
  },
  group: {
    icon: StackIcon,
    label: 'Group',
    accent: 'text-sky-500 dark:text-sky-400',
    border: 'border-sky-500/45 bg-sky-500/[0.06]',
    glow: 'shadow-sky-500/20',
  },
  router: {
    icon: ShareNetworkIcon,
    label: 'Router',
    accent: 'text-orange-500 dark:text-orange-400',
    border: 'border-orange-500/45 bg-orange-500/[0.06]',
    glow: 'shadow-orange-500/20',
  },
  agent: {
    icon: RobotIcon,
    label: 'Agent',
    accent: 'text-emerald-500 dark:text-emerald-400',
    border: 'border-emerald-500/45 bg-emerald-500/[0.06]',
    glow: 'shadow-emerald-500/20',
  },
  script: {
    icon: TerminalWindowIcon,
    label: 'Script',
    accent: 'text-cyan-500 dark:text-cyan-400',
    border: 'border-cyan-500/45 bg-cyan-500/[0.06]',
    glow: 'shadow-cyan-500/20',
  },
  recovery: {
    icon: ArrowCounterClockwiseIcon,
    label: 'Recovery',
    accent: 'text-rose-500 dark:text-rose-400',
    border: 'border-rose-500/45 bg-rose-500/[0.06]',
    glow: 'shadow-rose-500/20',
  },
  slot: {
    icon: CircleDashedIcon,
    label: 'Slot',
    accent: 'text-indigo-500 dark:text-indigo-400',
    border: 'border-dashed border-indigo-500/60 bg-indigo-500/[0.04]',
    glow: 'shadow-indigo-500/20',
  },
}

interface HoveredInput {
  from: string
  to: string
  label: string
}

const STATUS_STYLE: Record<RunNodeTone, { icon: typeof RobotIcon; className: string } | undefined> =
  {
    running: { icon: CircleNotchIcon, className: 'animate-spin text-status-info' },
    failed: { icon: XCircleIcon, className: 'text-status-danger' },
    done: { icon: CheckCircleIcon, className: 'text-status-success' },
    skipped: { icon: MinusCircleIcon, className: 'text-muted-foreground' },
    waiting: { icon: ClockIcon, className: 'text-muted-foreground' },
    idle: undefined,
  }

function readRemScale(): number {
  if (typeof window === 'undefined') return 1
  const fontSize = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize)
  return Number.isFinite(fontSize) && fontSize > 0 ? fontSize / 16 : 1
}

function useRemScale(): number {
  const [scale, setScale] = useState(readRemScale)
  useEffect(() => {
    const update = () => setScale(readRemScale())
    update()
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-ui-size', 'style', 'class'],
    })
    return () => observer.disconnect()
  }, [])
  return scale
}

export function PipelineGraph({
  root,
  packages,
  selected,
  onSelect,
  rootBadge = 'Entry',
  statusByPath,
  executedPaths,
}: {
  root: CompiledNode
  packages: PackageEntryInfo[]
  selected?: CompiledNode
  onSelect: (node: CompiledNode) => void
  rootBadge?: string
  statusByPath?: Map<string, string>
  executedPaths?: ReadonlySet<string>
}) {
  const layout = useMemo(
    () => buildReviewLayout(root, packages, { executedPaths }),
    [root, packages, executedPaths]
  )
  const containerRef = useRef<HTMLDivElement>(null)
  const scale = useRemScale()
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [fitMode, setFitMode] = useState<'width' | 'all' | 'custom'>('custom')
  const [customZoom, setCustomZoom] = useState(1)
  const [hovered, setHovered] = useState<HoveredInput | null>(null)
  const centeredRoot = useRef<string | undefined>(undefined)
  const selectedPath = selected?.path

  useEffect(() => {
    setHovered(null)
  }, [layout.root])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      setViewport({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const container = containerRef.current
    const rootNode = layout.nodeByPath.get(layout.root)
    if (!container || !rootNode || !viewport.width || centeredRoot.current === layout.root) {
      return
    }
    centeredRoot.current = layout.root
    setFitMode('custom')
    setCustomZoom(1)
    const left = (rootNode.x + rootNode.width / 2) * scale - container.clientWidth / 2
    requestAnimationFrame(() => {
      container.scrollLeft = Math.max(0, left)
      container.scrollTop = 0
    })
  }, [layout, viewport.width, scale])

  const widthFit = viewport.width
    ? Math.min(1, Math.max(0.25, (viewport.width / scale - 28) / layout.width))
    : 1
  const allFit = viewport.width
    ? Math.min(
        1,
        Math.max(
          0.2,
          Math.min(
            (viewport.width / scale - 28) / layout.width,
            (viewport.height / scale - 28) / layout.height
          )
        )
      )
    : 1
  const zoom = fitMode === 'width' ? widthFit : fitMode === 'all' ? allFit : customZoom

  const setZoom = (value: number): void => {
    setFitMode('custom')
    setCustomZoom(Math.min(1.6, Math.max(0.2, value)))
  }

  useEffect(() => {
    if (!selectedPath) return
    const node = layout.nodeByPath.get(selectedPath)
    const container = containerRef.current
    if (!node || !container) return
    const top = node.y * zoom * scale
    const bottom = (node.y + node.height) * zoom * scale
    const viewTop = container.scrollTop
    const viewBottom = viewTop + container.clientHeight
    if (top < viewTop + 24 * scale || bottom > viewBottom - 24 * scale) {
      container.scrollTo({
        top: Math.max(0, top - 48 * scale),
        behavior: 'smooth',
      })
    }
  }, [selectedPath, zoom, layout, scale])

  const sourceHighlight = hovered?.from
  const inputEdges = layout.edges.filter((edge) => {
    if (edge.kind !== 'input') return false
    if (hovered && edge.from === hovered.from && edge.to === hovered.to) return true
    return selectedPath ? edge.to === selectedPath : false
  })
  const visibleEdges = [...layout.edges.filter((edge) => edge.kind !== 'input'), ...inputEdges]

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="pointer-events-auto absolute top-2 right-2 z-20 flex items-center gap-1 rounded-popover border bg-background/95 p-1 shadow-sm backdrop-blur">
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={() => setZoom(zoom - 0.1)}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <MagnifyingGlassMinusIcon />
        </Button>
        <Text as="span" variant="micro" font="mono" tone="muted" className="min-w-10 text-center">
          {Math.round(zoom * 100)}%
        </Text>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={() => setZoom(zoom + 0.1)}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <MagnifyingGlassPlusIcon />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={() => setFitMode('all')}
          aria-label="Fit graph"
          title="Fit graph"
        >
          <ArrowsOutIcon />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={() => setFitMode('width')}
          aria-label="Fit graph width"
          title="Fit graph width"
        >
          <StackIcon />
        </Button>
      </div>

      <div ref={containerRef} className="min-h-0 flex-1 overflow-auto">
        <div
          className="relative mx-auto"
          style={{
            width: `${(layout.width * zoom) / 16}rem`,
            height: `${(layout.height * zoom) / 16}rem`,
          }}
        >
          <div
            className="relative origin-top-left"
            style={{
              width: `${layout.width / 16}rem`,
              height: `${layout.height / 16}rem`,
              transform: `scale(${zoom})`,
            }}
          >
            <svg
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              className="pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="review-arrow-flow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" className="fill-border" />
                </marker>
                <marker
                  id="review-arrow-route"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" className="fill-orange-500/70" />
                </marker>
                <marker
                  id="review-arrow-failure"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" className="fill-rose-500/70" />
                </marker>
                <marker
                  id="review-arrow-input"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" className="fill-status-info" />
                </marker>
              </defs>
              {visibleEdges.map((edge) => {
                const geometry = edgeGeometry(edge, layout.nodeByPath)
                if (!geometry) return null
                const highlighted =
                  (hovered &&
                    edge.kind === 'input' &&
                    edge.from === hovered.from &&
                    edge.to === hovered.to) ||
                  (selectedPath && edge.kind === 'input' && edge.to === selectedPath)
                return (
                  <path
                    key={edge.id}
                    d={geometry.path}
                    fill="none"
                    className={cn(
                      edge.kind === 'flow' && 'stroke-border',
                      edge.kind === 'route' && 'stroke-orange-500/60',
                      edge.kind === 'failure' && 'stroke-rose-500/60',
                      edge.kind === 'input' && 'stroke-status-info/60',
                      highlighted && edge.kind === 'input' && 'stroke-status-info'
                    )}
                    strokeWidth={highlighted ? 2.4 : 1.4}
                    strokeDasharray={
                      edge.kind === 'input' || edge.kind === 'failure' ? '5 4' : undefined
                    }
                    markerEnd={`url(#review-arrow-${edge.kind})`}
                  />
                )
              })}
            </svg>

            {layout.edges
              .filter((edge) => edge.kind === 'route' || edge.kind === 'failure')
              .map((edge) => {
                const geometry = edgeGeometry(edge, layout.nodeByPath)
                if (!geometry || !edge.label) return null
                return (
                  <Text
                    key={`label:${edge.id}`}
                    as="span"
                    variant="micro"
                    font="mono"
                    className={cn(
                      'absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-control border bg-background px-1.5 py-0.5 whitespace-nowrap',
                      edge.kind === 'route'
                        ? 'border-orange-500/35 text-orange-600 dark:text-orange-300'
                        : 'border-rose-500/35 text-rose-600 dark:text-rose-300'
                    )}
                    style={{
                      left: `${geometry.labelX / 16}rem`,
                      top: `${geometry.labelY / 16}rem`,
                    }}
                  >
                    {edge.label}
                  </Text>
                )
              })}

            {layout.nodes.map((node) => (
              <GraphNodeCard
                key={node.path}
                layoutNode={node}
                nodeByPath={layout.nodeByPath}
                rootPath={layout.root}
                rootBadge={rootBadge}
                selected={selectedPath === node.path}
                highlighted={sourceHighlight === node.path}
                onSelect={onSelect}
                onHoverInput={setHovered}
                hovered={hovered}
                statusByPath={statusByPath}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function GraphNodeCard({
  layoutNode,
  nodeByPath,
  rootPath,
  rootBadge,
  selected,
  highlighted,
  onSelect,
  onHoverInput,
  hovered,
  statusByPath,
}: {
  layoutNode: ReviewNode
  nodeByPath: Map<string, ReviewNode>
  rootPath: string
  rootBadge?: string
  selected: boolean
  highlighted: boolean
  onSelect: (node: CompiledNode) => void
  onHoverInput: (value: HoveredInput | null) => void
  hovered: HoveredInput | null
  statusByPath?: Map<string, string>
}) {
  const node = layoutNode.node
  const style = KIND_STYLE[layoutNode.kind]
  const Icon = style.icon
  const inputs = Object.entries(node.inputs ?? {})
  const status = statusByPath?.get(layoutNode.path)
  const tone = nodeStatusTone(status)
  const statusStyle = STATUS_STYLE[tone]
  const StatusIcon = statusStyle?.icon
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(node)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect(node)
        }
      }}
      className={cn(
        'group/node absolute flex cursor-pointer flex-col overflow-hidden rounded-popover border p-3 text-left shadow-sm transition-shadow outline-none',
        style.border,
        style.glow,
        selected && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
        highlighted && !selected && 'ring-2 ring-status-info ring-offset-2 ring-offset-background',
        !selected && !highlighted && tone === 'running' && 'ring-2 ring-status-info/60',
        !selected && !highlighted && tone === 'failed' && 'ring-2 ring-status-danger/60'
      )}
      style={{
        left: `${layoutNode.x / 16}rem`,
        top: `${layoutNode.y / 16}rem`,
        width: `${layoutNode.width / 16}rem`,
        height: `${layoutNode.height / 16}rem`,
      }}
      title={status ? `${style.label} ${node.name} · ${status}` : undefined}
      aria-label={`${style.label} ${node.name}${status ? ` · ${status}` : ''}`}
    >
      <div className="flex items-center gap-1.5">
        <Icon className={cn('size-4 shrink-0', style.accent)} aria-hidden="true" />
        <Text as="span" variant="micro" weight="semibold" overline className={style.accent}>
          {style.label}
        </Text>
        {layoutNode.path === rootPath && rootBadge ? (
          <Text
            as="span"
            variant="micro"
            tone="primary"
            weight="semibold"
            overline
            className="rounded-control border border-primary/35 bg-primary/10 px-1.5 py-0.5 tracking-wide"
          >
            {rootBadge}
          </Text>
        ) : null}
        {StatusIcon ? (
          <StatusIcon
            className={cn(
              'size-3.5 shrink-0',
              !node.enforcement && 'ml-auto',
              statusStyle?.className
            )}
            aria-hidden="true"
          />
        ) : null}
        {node.enforcement ? (
          <Text
            as="span"
            variant="micro"
            tone="muted"
            className="ml-auto rounded-control border px-1.5 py-0.5"
          >
            {node.enforcement}
          </Text>
        ) : null}
      </div>

      <div className="mt-1 min-w-0">
        <Text as="div" variant="body" weight="semibold" className="truncate leading-tight">
          {node.title}
        </Text>
        <Text as="div" variant="micro" font="mono" tone="muted" className="truncate">
          {node.name}
        </Text>
      </div>

      {node.slot ? (
        <Text
          as="div"
          variant="micro"
          className="mt-1.5 flex items-center gap-1.5 rounded-trace border border-dashed border-indigo-500/40 bg-indigo-500/5 px-2 py-1 text-indigo-600 dark:text-indigo-300"
        >
          <CircleDashedIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">Runtime pipeline runs here</span>
        </Text>
      ) : (
        <ModelLine model={layoutNode.model} script={layoutNode.kind === 'script'} />
      )}

      <div className="mt-1.5 min-h-0 border-t pt-1">
        {node.slot ? (
          <Text as="div" variant="micro" tone="muted" className="px-1">
            The routed pipeline replaces this slot.
          </Text>
        ) : inputs.length ? (
          <div className="space-y-0.5">
            {inputs.map(([label, path]) => {
              const active =
                hovered?.from === path && hovered.to === node.path && hovered.label === label
              return (
                <Text
                  key={`${label}:${path}`}
                  as="div"
                  variant="micro"
                  className={cn(
                    'flex items-center gap-1 rounded-trace px-1 py-0.5',
                    active ? 'bg-status-info/15 text-status-info' : 'text-muted-foreground'
                  )}
                  onMouseEnter={() => onHoverInput({ from: path, to: node.path, label })}
                  onMouseLeave={() => onHoverInput(null)}
                  onFocus={() => onHoverInput({ from: path, to: node.path, label })}
                  onBlur={() => onHoverInput(null)}
                  tabIndex={0}
                  title={`Input ${label} ← ${path}`}
                >
                  <Text
                    as="span"
                    variant="inherit"
                    weight="medium"
                    className="shrink-0 text-foreground/80"
                  >
                    {label}
                  </Text>
                  <span className="shrink-0">←</span>
                  <Text as="span" variant="inherit" className="truncate">
                    {inputLabel(path, nodeByPath, rootPath)}
                  </Text>
                </Text>
              )
            })}
          </div>
        ) : (
          <Text as="div" variant="micro" className="px-1 text-muted-foreground/70">
            no inputs
          </Text>
        )}
      </div>
    </div>
  )
}

function inputLabel(path: string, nodes: Map<string, ReviewNode>, rootPath: string): string {
  if (path === rootPath) return 'entry'
  const node = nodes.get(path)
  if (node) return node.node.title
  const segments = path.split('/')
  const last = segments[segments.length - 1] ?? path
  return last.replace(/^\d+-/, '')
}

function ModelLine({ model, script }: { model: NodeModelInfo; script: boolean }) {
  if (script) {
    return (
      <div className="mt-1 flex items-center gap-1.5">
        <Text
          as="span"
          variant="micro"
          tone="muted"
          className="rounded-control border px-1.5 py-0.5"
        >
          no model
        </Text>
        {model.inherited && model.origin ? (
          <Text as="span" variant="micro" tone="muted" className="truncate">
            {model.origin}
          </Text>
        ) : null}
      </div>
    )
  }

  if (!model.required && model.missing === 'both') {
    return (
      <div className="mt-1 flex items-center gap-1.5">
        <Text
          as="span"
          variant="micro"
          tone="muted"
          className="rounded-control border px-1.5 py-0.5"
        >
          no model
        </Text>
      </div>
    )
  }

  if (model.missing !== 'none') {
    return (
      <div className="mt-1 flex min-w-0 items-center gap-1.5">
        <Text
          as="span"
          variant="micro"
          weight="medium"
          className={cn(
            'shrink-0 rounded-control border px-1.5 py-0.5',
            model.missing === 'provider'
              ? 'border-status-warning/40 bg-status-warning/10 text-status-warning'
              : 'border-status-danger/40 bg-status-danger/10 text-status-danger'
          )}
          title={missingHint(model)}
        >
          {model.missing === 'provider'
            ? 'no provider'
            : model.missing === 'model'
              ? 'no model'
              : 'model unresolved'}
        </Text>
        {model.label !== 'model unresolved' ? (
          <Text as="span" variant="micro" font="mono" className="truncate text-foreground/80">
            {model.label}
          </Text>
        ) : null}
      </div>
    )
  }

  return (
    <div className="mt-1 flex min-w-0 items-center gap-1.5">
      {model.adapter ? (
        <Text
          as="span"
          variant="micro"
          tone="primary"
          className="shrink-0 rounded-control border border-primary/30 bg-primary/10 px-1.5 py-0.5"
          title={`Runs on the ${model.adapter} adapter`}
        >
          {model.adapter}
        </Text>
      ) : null}
      <Text as="span" variant="micro" font="mono" className="truncate text-foreground/80">
        {model.label}
      </Text>
      {model.inherited ? (
        <Text
          as="span"
          variant="micro"
          tone="muted"
          className="shrink-0 rounded-control border border-border/80 bg-muted/60 px-1.5 py-0.5"
          title={model.origin}
        >
          inherited
        </Text>
      ) : null}
      {model.inherited && model.origin ? (
        <Text as="span" variant="micro" tone="muted" className="truncate">
          {model.origin}
        </Text>
      ) : null}
    </div>
  )
}

function missingHint(model: NodeModelInfo): string {
  if (model.missing === 'provider') return `Model ${model.model} has no provider.`
  if (model.missing === 'model') return `Provider ${model.provider} has no model.`
  return model.required
    ? 'No model or provider resolved; the harness default will be used.'
    : 'No model or provider applies to this node.'
}

function edgeGeometry(
  edge: ReviewEdge,
  nodes: Map<string, ReviewNode>
): { path: string; labelX: number; labelY: number } | undefined {
  const from = nodes.get(edge.from)
  const to = nodes.get(edge.to)
  if (!from || !to) return undefined
  const x1 = from.x + from.width / 2
  const y1 = from.y + from.height
  const x2 = to.x + to.width / 2
  const y2 = to.y
  const mid = (y1 + y2) / 2
  return {
    path: `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`,
    labelX: x2,
    labelY: y2 - 10,
  }
}
