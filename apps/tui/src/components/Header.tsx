import { Box, Text } from 'ink'
import type { ReactNode } from 'react'
import type { StreamState } from '@clara/sdk'
import {
  LOGO_WIDTH,
  REDUCED_LOGO_WIDTH,
  logoRows,
  reducedLogoRows,
  type LogoRow,
} from '../brand/logo.ts'
import { displayWidth, truncate } from '../transcript/wrap.ts'
import { COLORS } from '../theme.ts'
import type { ConnectionView, Notice } from '../types.ts'
import { headerVersion } from '../version.ts'

const STREAM_LABELS: Record<StreamState, string> = {
  live: 'live',
  connecting: 'connecting',
  reconnecting: 'reconnecting',
  offline: 'offline',
}

const STREAM_COLORS: Record<StreamState, string> = {
  live: COLORS.success,
  connecting: COLORS.info,
  reconnecting: COLORS.warning,
  offline: COLORS.error,
}

const NOTICE_COLORS: Record<Notice['tone'], string> = {
  info: COLORS.info,
  success: COLORS.success,
  error: COLORS.error,
}

/** The fewest columns a right-hand message keeps when a row is tight. */
const RIGHT_MIN_WIDTH = 8

type Segment = {
  text: string
  color?: string
  dim?: boolean
  bold?: boolean
}

type RowWidths = {
  left: number
  right: number
}

export type HeaderProps = {
  version: string
  width: number
  connection: ConnectionView
  /** The hub approves every permission request without asking. */
  yolo?: boolean
  notice?: Notice
  scrollHint?: string
}

/**
 * The top of the screen: the aperture mark beside the product name, transport,
 * and non-live stream state. The version sits under the name, the latest notice
 * sits at the top right, and the scroll hint stays on the second row. A live
 * stream shows no state indicator, so an empty status means the stream is live.
 * The header never animates, so it stays stable across re-renders.
 */
export function Header({
  version,
  width,
  connection,
  yolo = false,
  notice,
  scrollHint,
}: HeaderProps) {
  const label = headerVersion(version, width)
  const versionText = `v${label}`
  const noticeText = notice?.text
  const brandText = connectionLabel(connection, yolo)

  if (width < 40) {
    const brand = splitRow(brandText, noticeText, width)
    const footer = splitRow(versionText, scrollHint, width)
    return (
      <Box flexDirection="column" width={width}>
        <HeaderRow
          width={width}
          left={<BrandLine connection={connection} yolo={yolo} width={brand.left} />}
          right={
            noticeText ? (
              <RightText text={noticeText} color={NOTICE_COLORS[notice.tone]} width={brand.right} />
            ) : undefined
          }
        />
        <HeaderRow
          width={width}
          left={<VersionLine text={versionText} width={footer.left} />}
          right={
            scrollHint ? (
              <RightText text={scrollHint} color={COLORS.muted} width={footer.right} />
            ) : undefined
          }
        />
      </Box>
    )
  }

  const compact = width < 60
  const rows = compact ? reducedLogoRows() : logoRows()
  const logoWidth = compact ? REDUCED_LOGO_WIDTH : LOGO_WIDTH
  const rightWidth = Math.max(1, width - logoWidth - 1)
  const brand = splitRow(brandText, noticeText, rightWidth)
  const footer = splitRow(versionText, scrollHint, rightWidth)

  return (
    <Box width={width}>
      <Logo rows={rows} />
      <Box flexDirection="column" marginLeft={1} width={rightWidth}>
        <HeaderRow
          width={rightWidth}
          left={<BrandLine connection={connection} yolo={yolo} width={brand.left} />}
          right={
            noticeText ? (
              <RightText text={noticeText} color={NOTICE_COLORS[notice.tone]} width={brand.right} />
            ) : undefined
          }
        />
        <HeaderRow
          width={rightWidth}
          left={<VersionLine text={versionText} width={footer.left} />}
          right={
            scrollHint ? (
              <RightText text={scrollHint} color={COLORS.muted} width={footer.right} />
            ) : undefined
          }
        />
      </Box>
    </Box>
  )
}

function HeaderRow({ width, left, right }: { width: number; left: ReactNode; right?: ReactNode }) {
  return (
    <Box width={width} justifyContent={right ? 'space-between' : 'flex-start'}>
      {left}
      {right ?? null}
    </Box>
  )
}

/**
 * The product name, its transport, and the stream state when it is not live.
 * Separators and transport stay dim so the name and the warning color lead.
 */
function BrandLine({
  connection,
  yolo,
  width,
}: {
  connection: ConnectionView
  yolo: boolean
  width: number
}) {
  const transport = connection.relay ? 'relay' : 'local'
  const segments: Segment[] = [
    { text: 'Clara', bold: true, color: COLORS.brand },
    { text: ` · ${transport}`, dim: true },
  ]
  if (connection.stream !== 'live') {
    segments.push({ text: ' · ', dim: true })
    segments.push({
      text: `● ${STREAM_LABELS[connection.stream]}`,
      color: STREAM_COLORS[connection.stream],
    })
  }
  if (yolo) {
    segments.push({ text: ' · ', dim: true })
    segments.push({ text: 'YOLO', bold: true, color: COLORS.warning })
  }
  return <Segments segments={segments} width={width} />
}

function VersionLine({ text, width }: { text: string; width: number }) {
  return <Segments segments={[{ text, dim: true }]} width={width} />
}

function RightText({ text, color, width }: { text: string; color: string; width: number }) {
  return (
    <Box width={width} justifyContent="flex-end">
      <Text color={color} wrap="truncate-end">
        {truncate(text, width)}
      </Text>
    </Box>
  )
}

/** Paint colored segments in order, cutting the last one when the row is tight. */
function Segments({ segments, width }: { segments: readonly Segment[]; width: number }) {
  let remaining = width
  const children: ReactNode[] = []
  for (const [index, segment] of segments.entries()) {
    if (remaining <= 0) break
    const text = truncate(segment.text, remaining)
    if (!text) break
    children.push(
      <Text key={index} bold={segment.bold} color={segment.color} dimColor={segment.dim}>
        {text}
      </Text>
    )
    remaining -= displayWidth(text)
    if (displayWidth(text) < displayWidth(segment.text)) break
  }
  return <Text wrap="truncate-end">{children}</Text>
}

function Logo({ rows }: { rows: readonly LogoRow[] }) {
  return (
    <Box flexDirection="column" flexShrink={0}>
      {rows.map((row, y) => (
        <Box key={y}>
          {row.map((cell, x) => (
            <Text key={x} color={cell.color}>
              {cell.text}
            </Text>
          ))}
        </Box>
      ))}
    </Box>
  )
}

/**
 * Split one header row between its left content and an optional right message.
 * The gap is one column; a tight row keeps room for the message before the left
 * content takes everything.
 */
function splitRow(left: string, right: string | undefined, width: number): RowWidths {
  if (!right) return { left: width, right: 0 }
  const available = Math.max(0, width - 1)
  const leftNeed = displayWidth(left)
  const rightNeed = displayWidth(right)
  if (leftNeed + rightNeed <= available) return { left: leftNeed, right: rightNeed }
  const rightWidth = Math.min(rightNeed, RIGHT_MIN_WIDTH, available)
  const leftWidth = Math.min(leftNeed, Math.max(0, available - rightWidth))
  return { left: leftWidth, right: Math.max(0, available - leftWidth) }
}

function connectionLabel(connection: ConnectionView, yolo: boolean): string {
  const transport = connection.relay ? 'relay' : 'local'
  const stream = connection.stream === 'live' ? '' : ` · ● ${STREAM_LABELS[connection.stream]}`
  return `Clara · ${transport}${stream}${yolo ? ' · YOLO' : ''}`
}
