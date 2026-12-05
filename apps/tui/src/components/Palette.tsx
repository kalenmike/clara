import { Box, Text } from 'ink'
import stringWidth from 'string-width'
import { COLORS } from '../theme.ts'
import type { PickerItem } from '../types.ts'

const MAX_ROWS = 8

export type PaletteProps = {
  title: string
  items: readonly PickerItem[]
  activeIndex: number
  width: number
  emptyText?: string
}

export type RowLayout = {
  label: string
  description: string
  padding: number
  badge: string
}

/** A small palette that floats above the composer. */
export function Palette({ title, items, activeIndex, width, emptyText }: PaletteProps) {
  const columns = Math.max(1, width)
  const { start, end } = visibleRange(items.length, activeIndex, MAX_ROWS)
  const visible = items.slice(start, end)

  return (
    <Box flexDirection="column">
      <Text bold color={COLORS.brand}>
        {truncateDisplay(title, columns)}
      </Text>
      {visible.length === 0 ? (
        <Text dimColor>{truncateDisplay(emptyText ?? 'No matches', columns)}</Text>
      ) : (
        visible.map((item, offset) => {
          const index = start + offset
          const previous = offset === 0 ? undefined : visible[offset - 1]
          return (
            <Box key={item.id} flexDirection="column">
              {item.group !== undefined && item.group !== previous?.group ? (
                <Text bold color={COLORS.muted}>
                  {truncateDisplay(item.group, columns)}
                </Text>
              ) : null}
              <PaletteRow item={item} active={index === activeIndex} width={columns} />
            </Box>
          )
        })
      )}
    </Box>
  )
}

function PaletteRow({ item, active, width }: { item: PickerItem; active: boolean; width: number }) {
  const layout = fitRow(item.label, item.description, item.badge, width)
  if (active) {
    const trailing = ' '.repeat(Math.max(0, width - stringWidth(rowString(layout))))
    return (
      <Text inverse bold color={COLORS.brand}>
        {layout.label}
        {layout.description ? <Text dimColor>{`  ${layout.description}`}</Text> : null}
        {layout.padding > 0 ? ' '.repeat(layout.padding) : ''}
        {layout.badge}
        {trailing}
      </Text>
    )
  }

  return (
    <Box>
      <Text color={item.disabled ? COLORS.faint : COLORS.assistant}>{layout.label}</Text>
      {layout.description ? <Text dimColor>{`  ${layout.description}`}</Text> : null}
      {layout.badge ? <Text>{' '.repeat(layout.padding)}</Text> : null}
      {layout.badge ? <Text color={COLORS.muted}>{layout.badge}</Text> : null}
    </Box>
  )
}

/** Keep the active row inside a window of at most `maxRows` items. */
export function visibleRange(
  itemCount: number,
  activeIndex: number,
  maxRows: number
): { start: number; end: number } {
  const rows = Math.max(1, maxRows)
  if (itemCount <= rows) return { start: 0, end: itemCount }
  const active = Math.max(0, Math.min(itemCount - 1, activeIndex))
  const start = Math.max(0, Math.min(itemCount - rows, active - Math.floor(rows / 2)))
  return { start, end: start + rows }
}

/** Truncate to a display width, ending with an ellipsis when cut. */
export function truncateDisplay(text: string, max: number): string {
  if (max <= 0) return ''
  if (stringWidth(text) <= max) return text
  if (max === 1) return '…'

  let output = ''
  let used = 0
  for (const char of text) {
    const width = stringWidth(char)
    if (used + width + 1 > max) break
    output += char
    used += width
  }
  return `${output}…`
}

export function fitRow(
  label: string,
  description: string | undefined,
  badge: string | undefined,
  width: number
): RowLayout {
  const columns = Math.max(1, width)
  const badgeText = badge ?? ''
  const reserve = badgeText ? stringWidth(badgeText) + 1 : 0
  const budget = Math.max(1, columns - reserve)
  const fittedLabel = truncateDisplay(label, budget)

  let fittedDescription = ''
  if (description) {
    const remaining = budget - stringWidth(fittedLabel) - 2
    if (remaining > 0) fittedDescription = truncateDisplay(description, remaining)
  }

  const used =
    stringWidth(fittedLabel) + (fittedDescription ? 2 + stringWidth(fittedDescription) : 0)
  const padding = badgeText ? Math.max(1, budget - used) : 0
  return { label: fittedLabel, description: fittedDescription, padding, badge: badgeText }
}

export function rowString(layout: RowLayout): string {
  const description = layout.description ? `  ${layout.description}` : ''
  return `${layout.label}${description}${' '.repeat(layout.padding)}${layout.badge}`
}

export function padToWidth(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - stringWidth(text)))
}
