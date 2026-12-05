import { Box, Text } from 'ink'
import type { StreamState } from '@clara/sdk'
import {
  LOGO_WIDTH,
  REDUCED_LOGO_WIDTH,
  logoRows,
  reducedLogoRows,
  type LogoRow,
} from '../brand/logo.ts'
import { SESSION_STATUS_LABELS, sessionStatusColor } from '../state/session-status.ts'
import { displayWidth, truncate } from '../transcript/wrap.ts'
import { COLORS } from '../theme.ts'
import type { ConnectionView, Notice, SessionStatusKind } from '../types.ts'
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
  threadStatus?: SessionStatusKind
  notice?: Notice
  scrollHint?: string
}

/**
 * The top of the screen: the aperture mark beside the product name, the
 * connection state, the active thread's state, and the latest notice. It never
 * animates, so the header stays stable across re-renders.
 */
export function Header({
  version,
  width,
  connection,
  threadStatus,
  notice,
  scrollHint,
}: HeaderProps) {
  const label = headerVersion(version, width)
  const statusText = threadStatus ? `● ${SESSION_STATUS_LABELS[threadStatus]}` : undefined
  const statusColor = threadStatus ? sessionStatusColor(threadStatus) : undefined
  const detail: Detail | undefined = notice
    ? { text: notice.text, color: NOTICE_COLORS[notice.tone] }
    : scrollHint
      ? { text: scrollHint, color: COLORS.muted }
      : undefined
  const connectionText = connectionLabel(connection)

  if (width < 40) {
    const fittedStatus =
      statusText === undefined ? undefined : truncate(statusText, Math.max(1, width - 6))
    const statusWidth = fittedStatus === undefined ? 0 : displayWidth(fittedStatus)
    const brandWidth = Math.max(0, width - statusWidth - (fittedStatus === undefined ? 0 : 1))
    const detailWidth = detail ? Math.max(0, width - displayWidth(connectionText) - 1) : 0
    const fittedConnection = detailWidth > 0 ? displayWidth(connectionText) : Math.max(0, width - 1)
    return (
      <Box flexDirection="column" width={width}>
        <Box width={width} justifyContent="space-between">
          <Brand label={label} width={brandWidth} />
          {fittedStatus ? <Text color={statusColor}>{fittedStatus}</Text> : null}
        </Box>
        <Box width={width} justifyContent="space-between">
          <ConnectionState connection={connection} maxWidth={fittedConnection} />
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
  const statusWidth = statusText === undefined ? 0 : displayWidth(statusText)
  const brandWidth = Math.max(0, rightWidth - statusWidth - (statusText === undefined ? 0 : 1))
  const detailWidth = detail
    ? Math.max(0, rightWidth - displayWidth(connectionText) - 1)
    : undefined

  return (
    <Box width={width}>
      <Logo rows={rows} />
      <Box flexDirection="column" marginLeft={1} width={rightWidth}>
        <Box width={rightWidth} justifyContent="space-between">
          <Brand label={label} width={brandWidth} />
          {statusText ? <Text color={statusColor}>{statusText}</Text> : null}
        </Box>
        <Box width={rightWidth} justifyContent="space-between">
          <ConnectionState connection={connection} />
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

function ConnectionState({
  connection,
  maxWidth,
}: {
  connection: ConnectionView
  maxWidth?: number
}) {
  const stream = connection.stream
  if (maxWidth !== undefined) {
    return (
      <Text color={STREAM_COLORS[stream]} wrap="truncate-end">
        {truncate(connectionLabel(connection), maxWidth)}
      </Text>
    )
  }
  return (
    <>
      <Text color={STREAM_COLORS[stream]}>● {STREAM_LABELS[stream]}</Text>
      {connection.relay ? <Text dimColor> · relay</Text> : null}
    </>
  )
}

function connectionLabel(connection: ConnectionView): string {
  return `● ${STREAM_LABELS[connection.stream]}${connection.relay ? ' · relay' : ''}`
}
