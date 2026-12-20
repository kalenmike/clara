import { Box, Text } from 'ink'
import { reducedLogoRows, type LogoRow } from '../brand/logo.ts'
import { COLORS } from '../theme.ts'

export type PairingScreenProps = {
  value: string
  onChange: (value: string) => void
  onSubmit: (value: string) => void
  onQuit: () => void
  error?: string
  width: number
  height: number
}

/**
 * The pairing screen. It is purely presentational: the App owns the keyboard,
 * feeds `value` in, and reacts to Enter and Escape, so this component never
 * reads stdin and never starts a pairing request on its own.
 */
export function PairingScreen(props: PairingScreenProps) {
  const { value, error, width, height } = props
  const contentWidth = Math.max(20, Math.min(64, width - 4))

  return (
    <Box
      width={width}
      height={height}
      flexDirection="column"
      alignItems="center"
      justifyContent="center"
    >
      <Box flexDirection="column" alignItems="center" width={contentWidth}>
        <Logo rows={reducedLogoRows()} />
        <Text bold color={COLORS.brand}>
          Pair this terminal
        </Text>
        <Text dimColor>Run `clara clients pair` in another terminal,</Text>
        <Text dimColor>then paste the pairing code below.</Text>
        <Box
          marginTop={1}
          borderStyle="round"
          borderColor={COLORS.brand}
          paddingX={1}
          width={contentWidth}
        >
          <Text color={value ? COLORS.assistant : COLORS.faint}>{value || 'clara1_…'}</Text>
          <Text color={COLORS.brand}>▌</Text>
        </Box>
        <Box marginTop={1}>
          <Text dimColor>Enter to pair · Esc to quit</Text>
        </Box>
        {error ? <Text color={COLORS.error}>{error}</Text> : null}
      </Box>
    </Box>
  )
}

function Logo({ rows }: { rows: readonly LogoRow[] }) {
  return (
    <Box flexDirection="column" alignItems="center">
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
