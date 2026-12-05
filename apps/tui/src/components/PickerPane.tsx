import { Box, Text } from 'ink'
import { attentionColor, COLORS } from '../theme.ts'
import type { PickerItem, PickerState } from '../types.ts'
import { fitRow, padToWidth, rowString, truncateDisplay, visibleRange } from './Palette.tsx'

const DEFAULT_ROWS = 8
const MARKER_WIDTH = 2

export type PickerPaneProps = {
  state: PickerState
  width: number
  maxRows?: number
}

/**
 * A titled picker for `/spaces`, `/threads`, and the other local commands. When
 * `state.selected` is present, each selected row gets a check mark.
 */
export function PickerPane({ state, width, maxRows = DEFAULT_ROWS }: PickerPaneProps) {
  const columns = Math.max(1, width)
  const rows = Math.max(1, maxRows)
  const contentWidth = Math.max(1, columns - MARKER_WIDTH)
  const { start, end } = visibleRange(state.items.length, state.index, rows)
  const visible = state.items.slice(start, end)
  const showCount = state.items.length > rows && columns >= 12

  return (
    <Box flexDirection="column">
      <Box>
        <Text bold color={COLORS.brand}>
          {truncateDisplay(state.title, showCount ? Math.max(1, columns - 6) : columns)}
        </Text>
        {showCount ? <Text dimColor>{` (${state.items.length})`}</Text> : null}
      </Box>
      {visible.length === 0 ? (
        <Text dimColor>{truncateDisplay(state.emptyText ?? 'Nothing here', columns)}</Text>
      ) : (
        visible.map((item, offset) => {
          const index = start + offset
          const previous = offset === 0 ? undefined : visible[offset - 1]
          const selected = state.selected?.includes(item.id) ?? false
          const marker = markerFor(item, selected)
          const layout = fitRow(item.label, item.description, item.badge, contentWidth)
          return (
            <Box key={item.id} flexDirection="column">
              {item.group !== undefined && item.group !== previous?.group ? (
                <Text bold color={COLORS.muted}>
                  {truncateDisplay(item.group, columns)}
                </Text>
              ) : null}
              {index === state.index ? (
                <Text inverse bold color={COLORS.brand}>
                  {padToWidth(`${marker.text}${rowString(layout)}`, columns)}
                </Text>
              ) : (
                <Box>
                  <Text color={marker.color}>{marker.text}</Text>
                  <Text color={item.disabled ? COLORS.faint : COLORS.assistant}>
                    {layout.label}
                  </Text>
                  {layout.description ? <Text dimColor>{`  ${layout.description}`}</Text> : null}
                  {layout.badge ? <Text>{' '.repeat(layout.padding)}</Text> : null}
                  {layout.badge ? <Text color={COLORS.muted}>{layout.badge}</Text> : null}
                </Box>
              )}
            </Box>
          )
        })
      )}
    </Box>
  )
}

function markerFor(item: PickerItem, selected: boolean): { text: string; color?: string } {
  if (selected) return { text: '✓ ', color: COLORS.success }
  const color = accentColor(item.accent)
  if (color) return { text: '● ', color }
  return { text: '  ' }
}

function accentColor(accent: PickerItem['accent']): string | undefined {
  if (accent === 'running') return COLORS.running
  if (accent === 'idle') return COLORS.idle
  if (accent) return attentionColor(accent)
  return undefined
}
