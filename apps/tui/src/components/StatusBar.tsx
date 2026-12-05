import { Box, Text } from 'ink'
import stringWidth from 'string-width'
import type { StreamState } from '@clara/sdk'
import { COLORS } from '../theme.ts'
import type { Notice, NoticeTone } from '../types.ts'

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

const NOTICE_COLORS: Record<NoticeTone, string> = {
  info: COLORS.info,
  success: COLORS.success,
  error: COLORS.error,
}

export type StatusBarProps = {
  busy: boolean
  stream: StreamState
  notice?: Notice
  hint: string
  width: number
}

/**
 * The bottom line: run/stream state on the left, a transient notice on the
 * right, and the shortcut hint underneath. It never scrolls the transcript.
 */
export function StatusBar({ busy, stream, notice, hint, width }: StatusBarProps) {
  const status = busy ? '● working' : `● ${STREAM_LABELS[stream]}`
  const statusWidth = stringWidth(status)
  const noticeWidth = Math.max(1, width - statusWidth - 1)

  return (
    <Box flexDirection="column" width={width}>
      <Box width={width}>
        <Text color={busy ? COLORS.warning : STREAM_COLORS[stream]}>{status}</Text>
        {notice ? (
          <Box width={noticeWidth} justifyContent="flex-end">
            <Text color={NOTICE_COLORS[notice.tone]} wrap="truncate-end">
              {notice.text}
            </Text>
          </Box>
        ) : null}
      </Box>
      {hint ? (
        <Box width={width}>
          <Text dimColor wrap="truncate-end">
            {hint}
          </Text>
        </Box>
      ) : null}
    </Box>
  )
}
