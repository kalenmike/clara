import { Box, Text, useApp, useInput } from 'ink'
import { useEffect, useState } from 'react'
import { Composer } from './components/Composer.tsx'
import { Header } from './components/Header.tsx'
import { SpaceBar } from './components/SpaceBar.tsx'
import { Transcript } from './components/Transcript.tsx'
import { DEMO_SLOTS, DEMO_TRANSCRIPT } from './demo/fixtures.ts'
import { COLORS } from './theme.ts'
import type { TuiOptions } from './types.ts'
import { tuiVersion } from './version.ts'

export function App({ options }: { options: TuiOptions }) {
  const { exit } = useApp()
  const [size, setSize] = useState(() => terminalSize())

  useEffect(() => {
    const onResize = () => setSize(terminalSize())
    process.stdout.on('resize', onResize)
    return () => {
      process.stdout.off('resize', onResize)
    }
  }, [])

  useInput((input, key) => {
    if (key.ctrl && input === 'c') exit()
  })

  const version = tuiVersion()
  const demo = options.demo
  const context = demo
    ? 'Clara › clara › OpenCode · build · GPT-5'
    : 'Connect with `clara pair hub`, then paste the code.'

  return (
    <Box flexDirection="column" width={size.width} height={size.height}>
      <Header
        version={version}
        width={size.width}
        connection={{
          status: demo ? 'connected' : 'connecting',
          stream: demo ? 'live' : 'connecting',
          relay: false,
        }}
      />
      <Box marginTop={1}>
        <SpaceBar slots={DEMO_SLOTS} />
      </Box>
      <Box marginTop={1}>
        <Text dimColor>{context}</Text>
      </Box>
      <Box flexDirection="column" flexGrow={1} marginTop={1} overflow="hidden">
        <Transcript lines={demo ? DEMO_TRANSCRIPT : []} />
      </Box>
      <Composer value={demo ? 'Try /spaces or @src/main.tsx' : ''} busy={false} />
      <Text dimColor>{demo ? 'Demo mode · Ctrl+C quit' : 'Connecting… · Ctrl+C quit'}</Text>
      <Text color={COLORS.faint}> </Text>
    </Box>
  )
}

function terminalSize(): { width: number; height: number } {
  return {
    width: process.stdout.columns ?? 80,
    height: process.stdout.rows ?? 24,
  }
}
