import { Box, Text } from 'ink'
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

type Detail = { text: string; color: string }

export type HeaderProps = {
  version: string
  width: number
  connection: ConnectionView
  notice?: Notice
  scrollHint?: string
}

/**
 * The top of the screen: the aperture mark beside the product name, the
 * connection transport and any non-live stream state on the first row, then
 * the live signal beside the latest notice or scroll position. The breadcrumb
 * below carries the active thread's state. It never animates, so the header
 * stays stable across re-renders.
 */
export function Header({ version, width, connection, notice, scrollHint }: HeaderProps) {
  const label = headerVersion(version, width)
  const detail: Detail | undefined = notice
    ? { text: notice.text, color: NOTICE_COLORS[notice.tone] }
    : scrollHint
      ? { text: scrollHint, color: COLORS.muted }
      : undefined
  const connectionText = connectionLabel(connection)
  const liveWidth = liveLabelWidth(connection)

  if (width < 40) {
    const connectionWidth = Math.min(displayWidth(connectionText), Math.max(0, width - 1))
    const brandWidth = Math.max(0, width - connectionWidth - (connectionWidth > 0 ? 1 : 0))
    const detailWidth = detail ? Math.max(0, width - liveWidth - (liveWidth > 0 ? 1 : 0)) : 0
    return (
      <Box flexDirection="column" width={width}>
        <Box width={width} justifyContent="space-between">
          <Brand label={label} width={brandWidth} />
          <ConnectionState connection={connection} maxWidth={Math.max(0, width - 1)} />
        </Box>
        <Box width={width} justifyContent="space-between" minHeight={1}>
          <LiveState connection={connection} />
          {detail ? (
            <Text color={detail.color} wrap="truncate-end">
              {truncate(detail.text, detailWidth)}
            </Text>
          ) : null}
        </Box>
      </Box>
    )
  }

  const compact = width < 60
  const rows = compact ? reducedLogoRows() : logoRows()
  const logoWidth = compact ? REDUCED_LOGO_WIDTH : LOGO_WIDTH
  const rightWidth = Math.max(1, width - logoWidth - 1)
  const connectionWidth = Math.min(displayWidth(connectionText), Math.max(0, rightWidth - 1))
  const brandWidth = Math.max(0, rightWidth - connectionWidth - (connectionWidth > 0 ? 1 : 0))
  const detailWidth = detail
    ? Math.max(0, rightWidth - liveWidth - (liveWidth > 0 ? 1 : 0))
    : undefined

  return (
    <Box width={width}>
      <Logo rows={rows} />
      <Box flexDirection="column" marginLeft={1} width={rightWidth}>
        <Box width={rightWidth} justifyContent="space-between">
          <Brand label={label} width={brandWidth} />
          <ConnectionState connection={connection} />
        </Box>
        <Box width={rightWidth} justifyContent="space-between" minHeight={1}>
          <LiveState connection={connection} />
          {detail ? (
            <Text color={detail.color} wrap="truncate-end">
              {truncate(detail.text, detailWidth ?? 0)}
            </Text>
          ) : null}
        </Box>
      </Box>
    </Box>
  )
}

function Brand({ label, width }: { label: string; width: number }) {
  const versionWidth = Math.max(0, width - 'Clara '.length)
  const version = truncate(label, versionWidth)
  return (
    <Text wrap="truncate-end">
      <Text bold color={COLORS.brand}>
        Clara
      </Text>
      {version ? <Text dimColor> {version}</Text> : null}
    </Text>
  )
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
 * The transport on the first row. A healthy stream shows only the transport so
 * the live dot can stay beside the notice; every other state travels with it.
 */
function ConnectionState({
  connection,
  maxWidth,
}: {
  connection: ConnectionView
  maxWidth?: number
}) {
  const transport = connection.relay ? 'relay' : 'local'
  const stream = connection.stream
  if (stream === 'live') {
    return (
      <Text dimColor>{maxWidth === undefined ? transport : truncate(transport, maxWidth)}</Text>
    )
  }
  const text = `● ${STREAM_LABELS[stream]} · ${transport}`
  if (maxWidth !== undefined) {
    return (
      <Text color={STREAM_COLORS[stream]} wrap="truncate-end">
        {truncate(text, maxWidth)}
      </Text>
    )
  }
  return (
    <Text>
      <Text color={STREAM_COLORS[stream]}>● {STREAM_LABELS[stream]}</Text>
      <Text dimColor> · {transport}</Text>
    </Text>
  )
}

/** The live dot keeps its place on the second row while the stream is healthy. */
function LiveState({ connection }: { connection: ConnectionView }) {
  if (connection.stream !== 'live') return <Box />
  return <Text color={STREAM_COLORS.live}>● {STREAM_LABELS[connection.stream]}</Text>
}

function connectionLabel(connection: ConnectionView): string {
  const transport = connection.relay ? 'relay' : 'local'
  return connection.stream === 'live'
    ? transport
    : `● ${STREAM_LABELS[connection.stream]} · ${transport}`
}

function liveLabelWidth(connection: ConnectionView): number {
  return connection.stream === 'live' ? displayWidth(`● ${STREAM_LABELS.live}`) : 0
}
