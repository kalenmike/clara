import {
  ArrowClockwiseIcon,
  CheckIcon,
  CopyIcon,
  FolderIcon,
  GearSixIcon,
  GitBranchIcon,
  MagnifyingGlassIcon,
  PlayIcon,
  PulseIcon,
  StopIcon,
  TerminalIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react'

export type IconName =
  | 'review'
  | 'runs'
  | 'traffic'
  | 'console'
  | 'settings'
  | 'refresh'
  | 'play'
  | 'stop'
  | 'copy'
  | 'folder'
  | 'search'
  | 'alert'
  | 'check'
  | 'close'

const icons: Record<IconName, typeof GitBranchIcon> = {
  review: GitBranchIcon,
  runs: PlayIcon,
  traffic: PulseIcon,
  console: TerminalIcon,
  settings: GearSixIcon,
  refresh: ArrowClockwiseIcon,
  play: PlayIcon,
  stop: StopIcon,
  copy: CopyIcon,
  folder: FolderIcon,
  search: MagnifyingGlassIcon,
  alert: WarningIcon,
  check: CheckIcon,
  close: XIcon,
}

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const SvgIcon = icons[name]
  const length = `${size / 16}rem`
  return (
    <SvgIcon
      aria-hidden="true"
      className="icon"
      weight="light"
      color="currentColor"
      style={{ width: length, height: length }}
    />
  )
}
