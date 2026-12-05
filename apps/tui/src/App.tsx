import { Box, Text, useInput } from 'ink'
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildPalette, type PaletteItem } from './composer/palette.ts'
import { createEditor, reduceEditor, type EditorState } from './composer/editor.ts'
import { findToken, replaceToken } from './composer/token.ts'
import { LOCAL_COMMANDS } from './commands/local.ts'
import { Composer } from './components/Composer.tsx'
import { ContextBar } from './components/ContextBar.tsx'
import { Header } from './components/Header.tsx'
import { HintBar } from './components/HintBar.tsx'
import { Palette } from './components/Palette.tsx'
import { PairingScreen } from './components/PairingScreen.tsx'
import { PermissionPrompt } from './components/PermissionPrompt.tsx'
import { PickerPane } from './components/PickerPane.tsx'
import { QuestionPrompt } from './components/QuestionPrompt.tsx'
import { ThreadDetails } from './components/ThreadDetails.tsx'
import { SpaceBar } from './components/SpaceBar.tsx'
import { Transcript } from './components/Transcript.tsx'
import { altCharacter, altSlotIndex, cycleSlotIndex } from './input/keys.ts'
import type { WheelSource } from './input/mouse.ts'
import { modelName, providerName } from './state/catalogs.ts'
import { questionPromptHeight } from './state/questions.ts'
import { useTui } from './state/use-tui.ts'
import { formatTranscript } from './transcript/format.ts'
import { anchorScrollOffset, clampOffset } from './transcript/viewport.ts'
import { displayWidth, wrapTranscriptLines } from './transcript/wrap.ts'
import { COLORS } from './theme.ts'
import type { TuiOptions } from './types.ts'

const COMPOSER_MAX_LINES = 6
const WHEEL_LINES = 3

export function App({ options, wheel }: { options: TuiOptions; wheel?: WheelSource }) {
  const controller = useTui(options)
  const width = Math.max(20, controller.width)
  const height = Math.max(10, controller.height)
  const [editor, setEditor] = useState<EditorState>(() => createEditor())
  const [paletteIndex, setPaletteIndex] = useState(0)
  const [dismissedToken, setDismissedToken] = useState<string | null>(null)
  const [scroll, setScroll] = useState(0)
  const [pairCode, setPairCode] = useState('')
  const lastCtrlC = useRef(0)

  const token = useMemo(() => findToken(editor.text, editor.cursor), [editor.text, editor.cursor])
  const tokenKey = token ? `${token.kind}:${token.start}:${token.end}:${token.query}` : null

  const paletteItems = useMemo(() => {
    if (!token || dismissedToken === tokenKey) return []
    return buildPalette({
      token,
      localCommands: LOCAL_COMMANDS,
      harnessCommands: controller.catalog.commands,
      files: controller.catalog.files,
      agents: controller.catalog.agents,
      skills: controller.catalog.skills,
      references: controller.catalog.references,
      harnessKind: controller.activeHarness?.kind ?? controller.activeLocation?.harnessKind,
    })
  }, [
    token,
    tokenKey,
    dismissedToken,
    controller.catalog.commands,
    controller.catalog.files,
    controller.catalog.agents,
    controller.catalog.skills,
    controller.catalog.references,
    controller.activeHarness?.kind,
    controller.activeLocation?.harnessKind,
  ])

  useEffect(() => {
    setPaletteIndex(0)
  }, [tokenKey])

  useEffect(() => {
    if (token?.kind === 'mention') controller.searchFiles(token.query)
  }, [token?.kind, token?.query, controller.searchFiles])

  useEffect(() => {
    setEditor(createEditor())
    setScroll(0)
    setDismissedToken(null)
  }, [controller.activeThread?.id])

  const transcriptLines = useMemo(
    () =>
      formatTranscript(controller.chat, {
        verbosity: controller.verbosity,
        answeredQuestions: controller.answeredQuestions,
      }),
    [controller.chat, controller.verbosity, controller.answeredQuestions]
  )

  const requestActive = Boolean(controller.permission || controller.question)
  const composerHeight = requestActive ? 0 : estimateComposerHeight(editor.text, width)
  const paletteHeight =
    !requestActive && paletteItems.length > 0 ? Math.min(8, paletteItems.length) + 1 : 0
  const permissionHeight = controller.permission ? 6 : 0
  const questionHeight =
    !controller.permission && controller.question ? questionPromptHeight(controller.question) : 0
  const headerRows = headerHeight(width)
  const hintRows = 1
  const detailsRows = 2
  const chromeRows =
    headerRows +
    2 +
    hintRows +
    detailsRows +
    composerHeight +
    paletteHeight +
    permissionHeight +
    questionHeight
  const paneRows = Math.max(1, height - chromeRows)

  const wrappedTranscript = useMemo(
    () => wrapTranscriptLines(transcriptLines, width),
    [transcriptLines, width]
  )
  const maxScroll = Math.max(0, wrappedTranscript.length - paneRows)
  const scrollOffset = Math.min(scroll, maxScroll)
  const previousTranscriptCount = useRef(wrappedTranscript.length)

  useEffect(() => {
    const previous = previousTranscriptCount.current
    previousTranscriptCount.current = wrappedTranscript.length
    setScroll((current) =>
      anchorScrollOffset(current, previous, wrappedTranscript.length, maxScroll)
    )
  }, [wrappedTranscript.length, maxScroll])

  useEffect(() => {
    if (!wheel) return
    return wheel((direction) => {
      setScroll((current) => clampOffset(current + direction * WHEEL_LINES, maxScroll))
    })
  }, [wheel, maxScroll])

  useInput((input, key) => {
    if (controller.screen === 'pairing') {
      if (key.return) {
        const code = pairCode.trim()
        if (code.length > 0) {
          setPairCode('')
          void controller.connectWithPairing(code)
        }
        return
      }
      if (key.backspace) {
        setPairCode((value) => value.slice(0, -1))
        return
      }
      if (key.escape) {
        controller.quit()
        return
      }
      if (key.ctrl && input === 'c') {
        controller.quit()
        return
      }
      if (input && !key.ctrl && !key.meta) {
        setPairCode((value) => `${value}${input.replace(/\r?\n/g, '')}`)
      }
      return
    }

    if (controller.screen !== 'ready') {
      if (key.ctrl && input === 'c') controller.quit()
      return
    }

    if (key.ctrl && input === 'c') {
      const now = Date.now()
      if (controller.busy) {
        void controller.interrupt()
        return
      }
      if (editor.text.length > 0) {
        setEditor(createEditor())
        setScroll(0)
        return
      }
      if (now - lastCtrlC.current < 1_500) {
        controller.quit()
        return
      }
      lastCtrlC.current = now
      return
    }

    const altSlot = altSlotIndex(input, key)
    if (altSlot !== undefined) {
      controller.setActiveSlot(altSlot)
      return
    }
    if (key.ctrl && /^[1-5]$/.test(input)) {
      controller.setActiveSlot(Number(input) - 1)
      return
    }
    if (key.ctrl && (key.leftArrow || key.rightArrow)) {
      const index = cycleSlotIndex(controller.slots, key.rightArrow ? 1 : -1)
      if (index !== undefined) controller.setActiveSlot(index)
      return
    }
    if (altCharacter(input, key) === 'h') {
      if (controller.helpOpen) controller.closeHelp()
      else {
        controller.closePicker()
        controller.openHelp()
      }
      return
    }
    if (key.ctrl && input === 'o') {
      controller.cycleVerbosity()
      return
    }

    if (controller.permission) {
      if (input === '1' || input === 'a') {
        void controller.replyPermission(controller.permission.id, 'once')
      } else if (input === '2' || input === 'A') {
        void controller.replyPermission(controller.permission.id, 'always')
      } else if (input === '3' || input === 'r') {
        void controller.replyPermission(controller.permission.id, 'reject')
      }
      return
    }

    if (controller.question) {
      if (key.escape) {
        void controller.skipQuestion()
        return
      }
      if (key.upArrow) {
        controller.moveQuestionOption(-1)
        return
      }
      if (key.downArrow) {
        controller.moveQuestionOption(1)
        return
      }
      if (key.leftArrow) {
        controller.moveQuestionField(-1)
        return
      }
      if (key.rightArrow) {
        controller.moveQuestionField(1)
        return
      }
      if (key.tab) {
        controller.moveQuestionField(key.shift ? -1 : 1)
        return
      }
      if (input === ' ') {
        controller.toggleQuestionOption()
        return
      }
      if (key.return) {
        void controller.confirmQuestion()
        return
      }
      if (key.backspace || key.delete) {
        controller.backspaceQuestionAnswer()
        return
      }
      if (input && !key.ctrl && !key.meta) {
        controller.typeQuestionAnswer(input)
      }
      return
    }

    if (controller.picker) {
      if (key.upArrow) controller.movePicker(-1)
      else if (key.downArrow) controller.movePicker(1)
      else if (key.return) controller.choosePicker()
      else if (key.escape) controller.closePicker()
      else if (input === ' ') controller.togglePickerSlot()
      return
    }

    if (controller.helpOpen) {
      if (key.escape || input === 'q') controller.closeHelp()
      return
    }

    const pageRows = Math.max(1, paneRows - 1)
    const halfPage = Math.max(1, Math.floor(paneRows / 2))
    if (key.pageUp) {
      scrollBy(pageRows)
      return
    }
    if (key.pageDown) {
      scrollBy(-pageRows)
      return
    }
    if (key.ctrl && input === 'u') {
      scrollBy(halfPage)
      return
    }
    if (key.ctrl && input === 'd') {
      scrollBy(-halfPage)
      return
    }
    if (key.shift && key.upArrow) {
      scrollBy(1)
      return
    }
    if (key.shift && key.downArrow) {
      scrollBy(-1)
      return
    }
    if (key.ctrl && key.home) {
      setScroll(maxScroll)
      return
    }
    if (key.ctrl && key.end) {
      setScroll(0)
      return
    }

    if (paletteItems.length > 0) {
      if (key.upArrow) {
        setPaletteIndex((index) => wrapIndex(index - 1, paletteItems.length))
        return
      }
      if (key.downArrow || key.tab) {
        setPaletteIndex((index) => (key.tab ? index : wrapIndex(index + 1, paletteItems.length)))
        if (key.tab) choosePaletteItem(paletteItems[paletteIndex])
        return
      }
      if (key.return) {
        choosePaletteItem(paletteItems[paletteIndex])
        return
      }
      if (key.escape) {
        setDismissedToken(tokenKey)
        return
      }
    }

    if (key.escape) {
      if (scrollOffset > 0) setScroll(0)
      return
    }

    if (key.ctrl && input === 'j') {
      setEditor((state) => reduceEditor(state, { type: 'newline' }))
      return
    }
    if (key.return) {
      submit()
      return
    }
    if (key.backspace) {
      setEditor((state) => reduceEditor(state, { type: 'backspace' }))
      return
    }
    if (key.delete) {
      setEditor((state) => reduceEditor(state, { type: 'delete' }))
      return
    }
    if (key.leftArrow) {
      setEditor((state) => reduceEditor(state, { type: 'left' }))
      return
    }
    if (key.rightArrow) {
      setEditor((state) => reduceEditor(state, { type: 'right' }))
      return
    }
    if (key.home) {
      setEditor((state) => reduceEditor(state, { type: 'home' }))
      return
    }
    if (key.end) {
      setEditor((state) => reduceEditor(state, { type: 'end' }))
      return
    }
    if (key.upArrow) {
      setEditor((state) =>
        reduceEditor(state, { type: 'history-prev', history: controller.history })
      )
      return
    }
    if (key.downArrow) {
      setEditor((state) =>
        reduceEditor(state, { type: 'history-next', history: controller.history })
      )
      return
    }
    if (input && !key.ctrl && !key.meta) {
      setEditor((state) => reduceEditor(state, { type: 'insert', text: input }))
    }
  })

  function submit(): void {
    const text = editor.text
    if (!text.trim()) return
    setEditor(createEditor())
    setDismissedToken(null)
    setScroll(0)
    void controller.send(text)
  }

  function scrollBy(delta: number): void {
    setScroll((value) => clampOffset(value + delta, maxScroll))
  }

  function choosePaletteItem(item: PaletteItem | undefined): void {
    if (!item || !token) return
    const local = item.id.startsWith('local:')
    if (local) {
      setEditor(createEditor())
      setDismissedToken(null)
      void controller.send(item.value.trim())
      return
    }
    const next = replaceToken(editor.text, token, item.value)
    setEditor({
      text: next.text,
      cursor: next.cursor,
      historyIndex: -1,
    })
    setPaletteIndex(0)
  }

  if (controller.screen === 'pairing') {
    return (
      <PairingScreen
        value={pairCode}
        onChange={setPairCode}
        onSubmit={(code) => void controller.connectWithPairing(code)}
        onQuit={controller.quit}
        error={controller.fatalError}
        width={width}
        height={height}
      />
    )
  }

  if (controller.screen === 'fatal') {
    return (
      <Box
        width={width}
        height={height}
        flexDirection="column"
        justifyContent="center"
        alignItems="center"
      >
        <Text bold color={COLORS.error}>
          Clara could not start
        </Text>
        <Text dimColor>{controller.fatalError ?? 'Unknown error'}</Text>
        <Text dimColor>Ctrl+C to quit</Text>
      </Box>
    )
  }

  if (controller.screen === 'connecting') {
    return (
      <Box flexDirection="column" width={width} height={height}>
        <Header version={controller.version} width={width} connection={controller.connection} />
        <Text dimColor>Connecting to the Clara hub…</Text>
      </Box>
    )
  }

  const notice = controller.notices.at(-1)
  const scrollHint =
    scrollOffset > 0
      ? `↑ ${scrollOffset} ${scrollOffset === 1 ? 'line' : 'lines'} · Esc`
      : undefined
  const threadTitle = controller.activeThread
    ? controller.activeThread.title?.trim() || 'Untitled thread'
    : 'New thread'
  const model = modelName(controller.catalog, controller.activeModel)
  const provider = controller.activeModel
    ? providerName(controller.catalog, controller.activeModel.providerID)
    : undefined

  return (
    <Box flexDirection="column" width={width} height={height}>
      <Header
        version={controller.version}
        width={width}
        connection={controller.connection}
        notice={notice}
        scrollHint={scrollHint}
      />
      <SpaceBar slots={controller.slots} />
      <ContextBar
        space={controller.activeSpace}
        project={controller.activeProject}
        location={controller.activeLocation}
        threadTitle={threadTitle}
        threadStatus={controller.threadStatus}
        width={width}
      />
      <Box height={paneRows} flexDirection="column" overflow="hidden">
        {controller.picker ? (
          <PickerPane state={controller.picker} width={width} maxRows={Math.max(1, paneRows - 1)} />
        ) : controller.helpOpen ? (
          <HelpPane width={width} />
        ) : (
          <Transcript
            lines={wrappedTranscript}
            width={width}
            maxLines={paneRows}
            scrollOffset={scrollOffset}
            preWrapped
          />
        )}
      </Box>
      {controller.permission ? (
        <PermissionPrompt request={controller.permission} width={width} />
      ) : controller.question ? (
        <QuestionPrompt prompt={controller.question} width={width} />
      ) : null}
      {!requestActive && paletteItems.length > 0 ? (
        <Palette
          title={token?.kind === 'command' ? 'Commands' : 'Mentions'}
          items={paletteItems}
          activeIndex={paletteIndex}
          width={width}
          emptyText={token?.kind === 'command' ? 'No matching command' : 'No matching mention'}
        />
      ) : null}
      <HintBar width={width} />
      {!requestActive ? (
        <Composer
          value={editor.text}
          cursor={editor.cursor}
          width={width}
          busy={controller.busy}
          paletteOpen={paletteItems.length > 0}
        />
      ) : null}
      <ThreadDetails
        harness={
          controller.activeHarness?.label?.trim() ||
          controller.activeLocation?.harnessLabel?.trim() ||
          controller.activeHarness?.kind?.trim() ||
          controller.activeLocation?.harnessKind?.trim()
        }
        model={model}
        agent={controller.activeAgent}
        provider={provider}
        width={width}
      />
    </Box>
  )
}

function HelpPane({ width }: { width: number }) {
  return (
    <Box flexDirection="column" width={width}>
      <Text bold color={COLORS.brand}>
        Clara commands
      </Text>
      {LOCAL_COMMANDS.map((command) => (
        <Text key={command.name}>
          <Text color={COLORS.brand}>{command.usage}</Text>
          <Text dimColor> · {command.description}</Text>
        </Text>
      ))}
      <Text> </Text>
      <Text bold color={COLORS.brand}>
        Keys
      </Text>
      <Text dimColor>Enter send · Ctrl+J newline · Tab/↑/↓ palette</Text>
      <Text dimColor>Alt+1..5 Space · Ctrl+←/→ cycle Spaces · Alt+H help</Text>
      <Text dimColor>PgUp/PgDn page · Shift+↑/↓ line · Ctrl+U/D half page</Text>
      <Text dimColor>Ctrl+Home/End oldest/newest · mouse wheel · Esc newest</Text>
      <Text dimColor>Ctrl+O detail · Ctrl+C interrupt, clear input, or quit</Text>
      <Text dimColor>Esc closes a palette, picker, or help</Text>
      <Text dimColor>Harness commands: /&lt;kind&gt;:&lt;name&gt;</Text>
    </Box>
  )
}

function estimateComposerHeight(text: string, width: number): number {
  const contentWidth = Math.max(1, width - 3)
  const lines = text.split('\n').reduce((total, line) => {
    return total + Math.max(1, Math.ceil(displayWidth(line) / contentWidth))
  }, 0)
  return 1 + Math.min(COMPOSER_MAX_LINES, Math.max(1, lines))
}

function headerHeight(width: number): number {
  return width < 60 ? 2 : 4
}

function wrapIndex(index: number, length: number): number {
  if (length <= 0) return 0
  return (index + length) % length
}
