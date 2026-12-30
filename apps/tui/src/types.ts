import type {
  ChatSnapshot,
  ClaraAgent,
  ClaraCommand,
  ClaraForm,
  ClaraFormField,
  ClaraFormValue,
  ClaraHarnessConnection,
  ClaraModel,
  ClaraModelRef,
  ClaraPermissionRequest,
  ClaraProject,
  ClaraProjectLocation,
  ClaraProvider,
  ClaraReference,
  ClaraThread,
  ClaraSkill,
  ClaraSpace,
  ConnectionStatus,
  StreamState,
} from '@clara/sdk'

/** The four Attention states Clara already uses on the web client. */
export type AttentionKind = 'question' | 'error' | 'plan' | 'review'

/** The six marks a thread can show, matching the web client. */
export type ThreadStatusKind = AttentionKind | 'active' | 'idle'

/** Problems, approvals, replies, and work with no result yet. */
export type ThreadGroup = 'attention' | 'drafts' | 'working' | 'snoozed'

/** How much of an assistant turn the transcript shows. */
export type Verbosity = 'focus' | 'activity' | 'debug'

/** A terminal app can only be connecting, pairing, ready, or finished. */
type Screen = 'connecting' | 'pairing' | 'ready' | 'fatal'

type NoticeTone = 'info' | 'error' | 'success'

export type Notice = {
  tone: NoticeTone
  text: string
}

export type FormAnswerValue = ClaraFormValue

/** One question and the answer the person submitted. */
export type AnsweredQuestionItem = {
  question: string
  answer: string
}

/** A form answer kept in the transcript even before the harness records it. */
export type AnsweredQuestion = {
  id: string
  threadID: string
  time: number
  title: string
  items: AnsweredQuestionItem[]
}

/** One pending question form, stepped through one field at a time. */
export type QuestionPrompt = {
  form: ClaraForm
  fields: readonly ClaraFormField[]
  index: number
  /** Highlighted option for a choice or boolean field. */
  option: number
  answers: Record<string, FormAnswerValue>
  /** The answer line for free-text and number fields. */
  text: string
}

/** One rendered transcript line. Styling stays out of the message formatter. */
export type TranscriptTone =
  'user' | 'assistant' | 'dim' | 'error' | 'system' | 'success' | 'question'

export type TranscriptLine = {
  text: string
  tone: TranscriptTone
  bold?: boolean
  /** Paint the whole terminal width, used for user messages. */
  block?: boolean
}

/** One of the five Space slots in the header. */
export type SpaceSlot = {
  index: number
  space?: ClaraSpace
  kind: AttentionKind | null
  running: number
  active: boolean
}

/** One row in the `/threads` picker. */
export type ThreadRow = {
  thread: ClaraThread
  group: ThreadGroup
  kind: AttentionKind | null
  running: boolean
  unread: boolean
}

export type LocalCommandName =
  | 'spaces'
  | 'projects'
  | 'harness'
  | 'models'
  | 'agents'
  | 'threads'
  | 'new'
  | 'archive'
  | 'snooze'
  | 'interrupt'
  | 'permissions'
  | 'yolo'
  | 'help'
  | 'quit'

export type LocalCommand = {
  name: LocalCommandName
  args: string[]
}

/** The action the composer should take for one submission. */
export type SendPlan =
  | { kind: 'local'; command: LocalCommand }
  | { kind: 'command'; name: string; text: string }
  | { kind: 'prompt'; text: string }

export type PickerKind =
  'spaces' | 'projects' | 'harness' | 'models' | 'agents' | 'threads' | 'permissions' | 'help'

export type PickerItem = {
  id: string
  label: string
  description?: string
  group?: string
  badge?: string
  disabled?: boolean
  /** The value a picker action reads, when it differs from the display id. */
  value?: string
  /** The attention/running color for a thread or Space row. */
  accent?: AttentionKind | 'running' | 'idle'
}

export type PickerState = {
  kind: PickerKind
  title: string
  items: PickerItem[]
  index: number
  /** Selected slot IDs for `/spaces`. */
  selected?: readonly string[]
  emptyText?: string
}

export type Catalog = {
  models: ClaraModel[]
  providers: ClaraProvider[]
  agents: ClaraAgent[]
  commands: ClaraCommand[]
  skills: ClaraSkill[]
  references: ClaraReference[]
  files: string[]
  harnessID?: string
  directory?: string
  loaded: boolean
  error?: string
}

export type ConnectionView = {
  status: ConnectionStatus
  stream: StreamState
  relay: boolean
  hubVersion?: string
  error?: string
}

export type TuiConfig = {
  version: 2
  spaceIDs: string[]
  activeSpaceID?: string
  lastProjectBySpace: Record<string, string>
  lastLocationBySpace: Record<string, string>
  lastThreadBySpace: Record<string, string>
  lastAgentByHarness: Record<string, string>
  lastModelByHarness: Record<string, ClaraModelRef>
  promptHistory: string[]
}

export type TuiOptions = {
  pair?: string
  store?: string
  ws?: string
  selfCheck: boolean
  version: boolean
  help: boolean
}

/**
 * Everything the terminal screen reads. The App owns focus and key routing;
 * the controller owns Clara state.
 */
export type TuiSnapshot = {
  screen: Screen
  fatalError?: string
  connecting: boolean
  connection: ConnectionView
  version: string
  spaces: ClaraSpace[]
  harnesses: ClaraHarnessConnection[]
  slots: SpaceSlot[]
  activeSpace?: ClaraSpace
  activeProject?: ClaraProject
  activeLocation?: ClaraProjectLocation
  activeHarness?: ClaraHarnessConnection
  activeThread?: ClaraThread
  activeModel?: ClaraModelRef
  activeAgent?: string
  threadStatus?: ThreadStatusKind
  chat: ChatSnapshot
  threads: ThreadRow[]
  catalog: Catalog
  pendingPermissions: ClaraPermissionRequest[]
  /** The hub approves every permission request without asking. */
  yolo: boolean
  forms: ClaraForm[]
  answeredQuestions: AnsweredQuestion[]
  notices: Notice[]
  picker: PickerState | null
  helpOpen: boolean
  permission?: ClaraPermissionRequest
  question?: QuestionPrompt
  busy: boolean
  verbosity: Verbosity
  width: number
  height: number
  history: readonly string[]
}

export type TuiActions = {
  connectWithPairing: (code: string) => Promise<void>
  setActiveSlot: (index: number) => void
  activateSpace: (spaceID: string) => void
  toggleSpaceSlot: (spaceID: string) => void
  selectProject: (projectID: string) => void
  selectLocation: (locationID: string) => void
  selectThread: (threadID: string | null) => void
  startNewThread: () => void
  send: (text: string) => Promise<void>
  interrupt: () => Promise<void>
  replyPermission: (requestID: string, decision: 'once' | 'always' | 'reject') => Promise<void>
  moveQuestionOption: (direction: 1 | -1) => void
  toggleQuestionOption: () => void
  moveQuestionField: (direction: 1 | -1) => void
  confirmQuestion: () => Promise<void>
  typeQuestionAnswer: (text: string) => void
  backspaceQuestionAnswer: () => void
  skipQuestion: () => Promise<void>
  switchModel: (model: ClaraModelRef) => Promise<void>
  switchAgent: (agent: string) => Promise<void>
  searchFiles: (query: string) => void
  openPicker: (kind: PickerKind) => void
  closePicker: () => void
  movePicker: (direction: 1 | -1) => void
  choosePicker: () => void
  togglePickerSlot: () => void
  openHelp: () => void
  closeHelp: () => void
  cycleVerbosity: () => void
  dismissNotice: () => void
  refresh: () => void
  quit: () => void
}

export type TuiController = TuiSnapshot & TuiActions
