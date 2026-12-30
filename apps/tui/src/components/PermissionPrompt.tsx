import { Box, Text } from 'ink'
import type { ClaraPermissionRequest } from '@clara/sdk'
import { COLORS } from '../theme.ts'
import { truncateToWidth } from './ContextBar.tsx'

export function PermissionPrompt({
  request,
  width,
}: {
  request: ClaraPermissionRequest
  width: number
}) {
  const resources = request.resources.length > 0 ? request.resources.join(', ') : 'No resources'
  const canRemember = request.alwaysAvailable !== false
  return (
    <Box
      flexDirection="column"
      width={width}
      borderStyle="round"
      borderColor={COLORS.warning}
      paddingX={1}
    >
      <Text bold color={COLORS.warning}>
        Approval needed
      </Text>
      <Text color={COLORS.assistant}>{truncateToWidth(request.action, width - 4)}</Text>
      <Text dimColor>{truncateToWidth(resources, width - 4)}</Text>
      {request.message ? <Text dimColor>{truncateToWidth(request.message, width - 4)}</Text> : null}
      {canRemember && request.save?.length ? (
        <Text dimColor>
          {truncateToWidth(`Always covers: ${request.save.join(', ')}`, width - 4)}
        </Text>
      ) : null}
      <Text>
        <Text color={COLORS.success}>1</Text> allow once ·{' '}
        {canRemember ? (
          <>
            <Text color={COLORS.info}>2</Text> always allow ·{' '}
          </>
        ) : null}
        <Text color={COLORS.error}>3</Text> reject
      </Text>
    </Box>
  )
}
