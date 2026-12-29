import { MARKDOWN_THEME_TOKEN_NAMES, type ThemeTokenName } from '@clara/theme'

export type ColorTokenGroup = {
  id: string
  label: string
  tokens: readonly ThemeTokenName[]
}

const SURFACES = [
  'background',
  'card',
  'popover',
  'secondary',
  'muted',
  'accent',
  'sidebar',
  'sidebar-accent',
] as const satisfies readonly ThemeTokenName[]

const TEXT = [
  'foreground',
  'card-foreground',
  'popover-foreground',
  'secondary-foreground',
  'muted-foreground',
  'accent-foreground',
  'sidebar-foreground',
  'sidebar-accent-foreground',
] as const satisfies readonly ThemeTokenName[]

const ACTIONS = [
  'primary',
  'primary-foreground',
  'destructive',
  'status-success',
  'status-warning',
  'status-info',
  'status-danger',
  'sidebar-primary',
  'sidebar-primary-foreground',
  'ring',
  'sidebar-ring',
] as const satisfies readonly ThemeTokenName[]

const BORDERS = ['border', 'input', 'sidebar-border'] as const satisfies readonly ThemeTokenName[]

const CHARTS = [
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
] as const satisfies readonly ThemeTokenName[]

export const COLOR_TOKEN_GROUPS = [
  { id: 'surfaces', label: 'Surfaces', tokens: SURFACES },
  { id: 'text', label: 'Text', tokens: TEXT },
  { id: 'actions', label: 'Actions & status', tokens: ACTIONS },
  { id: 'borders', label: 'Borders', tokens: BORDERS },
  { id: 'charts', label: 'Charts', tokens: CHARTS },
] as const satisfies readonly ColorTokenGroup[]

export const MARKDOWN_COLOR_TOKENS = MARKDOWN_THEME_TOKEN_NAMES
