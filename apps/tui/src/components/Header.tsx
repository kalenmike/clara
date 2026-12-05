import { Box, Text } from 'ink'
import type { StreamState } from '@clara/sdk'
import { logoRows, reducedLogoRows, type LogoRow } from '../brand/logo.ts'
import { COLORS } from '../theme.ts'
import type { ConnectionView } from '../types.ts'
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

/**
 * The top of the screen: the aperture mark beside the product name, the
 * version, and a small connection state. It never animates, so the header
 * stays stable across re-renders.
 */
export function Header({
  version,
  width,
  connection,
}: {
  version: string
  width: number
  connection: ConnectionView
}) {
  const label = headerVersion(version, width)

  if (width < 40) {
    return (
      <Box>
        <Text bold color={COLORS.brand}>
          Clara
        </Text>
        <Text dimColor> {label}</Text>
        <Text dimColor> · </Text>
        <ConnectionState connection={connection} />
      </Box>
    )
  }

  const rows = width < 60 ? reducedLogoRows() : logoRows()

  return (
    <Box>
      <Logo rows={rows} />
      <Box flexDirection="column" marginLeft={1}>
        <Box>
          <Text bold color={COLORS.brand}>
            Clara
          </Text>
          <Text dimColor> {label}</Text>
        </Box>
        <Box>
          <ConnectionState connection={connection} />
        </Box>
      </Box>
    </Box>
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

function ConnectionState({ connection }: { connection: ConnectionView }) {
  const stream = connection.stream
  return (
    <>
      <Text color={STREAM_COLORS[stream]}>● {STREAM_LABELS[stream]}</Text>
      {connection.relay ? <Text dimColor> · relay</Text> : null}
    </>
  )
}
