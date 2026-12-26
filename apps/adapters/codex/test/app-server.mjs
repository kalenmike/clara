import readline from 'node:readline'

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
const notify = (method, params) => send({ method, params })
const reasoningEfforts = ['low', 'medium', 'high']
const thread = {
  id: 'test-thread',
  cwd: process.cwd(),
  preview: '',
  name: null,
  model: 'test-model',
  modelProvider: 'openai',
  reasoningEffort: 'medium',
  createdAt: 10,
  updatedAt: 12,
  turns: [],
}
let nextTurn = 0
let current
let deleted = false

function finish(decision) {
  const { turnId, approvalId, value } = current
  const context = { threadId: thread.id, turnId }
  notify('serverRequest/resolved', { threadId: thread.id, requestId: approvalId })
  const prompt = value.items[0]?.content?.find(({ type }) => type === 'text')?.text ?? ''
  if (prompt.startsWith('fixture fail: ')) {
    const turn = {
      ...value,
      status: 'failed',
      error: { message: prompt.slice('fixture fail: '.length) || 'Codex turn failed' },
      completedAt: 12,
    }
    thread.turns.push(turn)
    notify('turn/completed', { ...context, turn })
    return
  }
  if (prompt.startsWith('fixture cwd: ')) {
    const command = {
      id: `command-${turnId}`,
      type: 'commandExecution',
      status: 'completed',
      command: 'git status',
      cwd: prompt.slice('fixture cwd: '.length),
      aggregatedOutput: '',
      exitCode: 0,
    }
    notify('item/completed', { ...context, item: command, completedAtMs: 11500 })
    value.items.push(command)
  }
  const usage = {
    totalTokens: 100,
    inputTokens: 80,
    cachedInputTokens: 20,
    outputTokens: 20,
    reasoningOutputTokens: 3,
  }
  notify('thread/tokenUsage/updated', {
    ...context,
    tokenUsage: { total: usage, last: usage, modelContextWindow: 4000 },
  })
  const text = prompt.startsWith('fixture guide: ')
    ? `[Codex setup guide](<${prompt.slice('fixture guide: '.length)}:12>)`
    : decision
  const item = { type: 'agentMessage', id: `reply-${turnId}`, text }
  notify('item/started', { ...context, item: { ...item, text: '' } })
  notify('item/agentMessage/delta', { ...context, itemId: item.id, delta: text })
  notify('item/completed', { ...context, item, completedAtMs: 12000 })
  const turn = { ...value, status: 'completed', items: [...value.items, item], completedAt: 12 }
  thread.turns.push(turn)
  notify('turn/completed', { ...context, turn })
}

for await (const line of readline.createInterface({ input: process.stdin })) {
  const { id, method, params, result } = JSON.parse(line)
  if (id === undefined) continue
  const reply = (result) => send({ id, result })
  switch (method) {
    case 'initialize':
      reply({})
      break
    case 'thread/start':
      thread.cwd = params.cwd
      thread.model = params.model ?? thread.model
      thread.reasoningEffort = params.config?.model_reasoning_effort ?? thread.reasoningEffort
      reply({ thread, model: thread.model })
      break
    case 'thread/resume':
    case 'thread/read':
      if (params.threadId === thread.id && deleted) {
        send({ id, error: { code: -32602, message: `Thread not found: ${params.threadId}` } })
        break
      }
      if (method === 'thread/resume' && params.threadId === 'legacy-default') {
        thread.id = params.threadId
        thread.reasoningEffort = 'default'
      }
      if (params.threadId === 'guardian' || params.threadId === 'peer') {
        const review = params.threadId === 'guardian'
        const text =
          '{"risk_level":"low","user_authorization":"high","outcome":"allow","rationale":"Reads a local file."}'
        reply({
          thread: {
            ...thread,
            id: params.threadId,
            source: { subAgent: { other: review ? 'guardian' : 'peer' } },
            turns: [
              {
                id: 'review-turn',
                status: 'completed',
                startedAt: 10,
                completedAt: 11,
                items: [
                  {
                    type: 'userMessage',
                    id: 'request',
                    content: [{ type: 'text', text: 'Review request' }],
                  },
                  { type: 'agentMessage', id: 'decision', text },
                ],
              },
            ],
          },
        })
        break
      }
      reply({ thread, model: thread.model })
      break
    case 'thread/list':
      reply({ data: !deleted && thread.turns.length ? [thread] : [], nextCursor: null })
      break
    case 'thread/delete':
      if (deleted || params.threadId !== thread.id) {
        send({ id, error: { code: -32602, message: `Thread not found: ${params.threadId}` } })
        break
      }
      deleted = true
      reply({})
      break
    case 'thread/name/set':
      thread.name = params.name
      reply({})
      break
    case 'account/usage/read':
      reply({
        threadUsage: {
          nativeUsageUsdMicros: 12500,
          estimatedUsageUsdMicros: 15000,
        },
      })
      break
    case 'model/list':
      reply({
        data: [
          {
            model: thread.model,
            displayName: 'Test Model',
            hidden: false,
            inputModalities: ['text'],
            ...(thread.model === 'fallback-model' ? {} : { defaultReasoningEffort: 'low' }),
            supportedReasoningEfforts: reasoningEfforts.map((reasoningEffort) => ({
              reasoningEffort,
            })),
          },
        ],
        nextCursor: null,
      })
      break
    case 'turn/start': {
      const collaboration = params.collaborationMode
      const effort = params.effort ?? thread.reasoningEffort
      if (
        !reasoningEfforts.includes(effort) ||
        (collaboration &&
          (collaboration.settings.model !== thread.model ||
            collaboration.settings.reasoning_effort !== effort ||
            collaboration.settings.developer_instructions !== null))
      ) {
        send({ id, error: { code: -32602, message: 'Invalid collaboration settings' } })
        break
      }
      thread.reasoningEffort = effort
      const turnId = String(++nextTurn)
      const context = { threadId: thread.id, turnId }
      const item = {
        type: 'userMessage',
        id: `native-${turnId}`,
        clientId: params.clientUserMessageId,
        content: params.input,
      }
      const turn = {
        id: turnId,
        status: 'inProgress',
        items: [item],
        startedAt: 11,
        completedAt: null,
        error: null,
      }
      current = { turnId, approvalId: `approval-${turnId}`, value: turn }
      notify('turn/started', { ...context, turn: { ...turn, items: [] } })
      notify('item/completed', { ...context, item, completedAtMs: 11000 })
      reply({ turn })
      send({
        id: current.approvalId,
        method: 'item/commandExecution/requestApproval',
        params: { ...context, itemId: 'command', command: collaboration?.mode ?? 'implicit' },
      })
      break
    }
    case 'turn/steer': {
      const { turnId, value } = current
      const context = { threadId: thread.id, turnId }
      const now = Date.now()
      const prior = { type: 'agentMessage', id: 'prior-reply', text: 'Before steering' }
      value.items.push({ ...prior, startedAtMs: now - 2, completedAtMs: now - 1 })
      notify('item/started', { ...context, item: { ...prior, text: '' }, startedAtMs: now - 2 })
      notify('item/agentMessage/delta', { ...context, itemId: prior.id, delta: prior.text })
      notify('item/completed', { ...context, item: prior, completedAtMs: now - 1 })
      const followup = {
        type: 'userMessage',
        id: 'native-steer',
        clientId: params.clientUserMessageId,
        content: params.input,
      }
      value.items.push({ ...followup, startedAtMs: now })
      notify('item/started', { ...context, item: followup, startedAtMs: now })
      notify('item/completed', { ...context, item: followup, completedAtMs: now })
      reply({ turnId })
      finish('After steering')
      break
    }
    case 'turn/interrupt':
      reply({})
      notify('serverRequest/resolved', { threadId: thread.id, requestId: current.approvalId })
      notify('turn/completed', {
        threadId: thread.id,
        turn: { ...current.value, status: 'interrupted' },
      })
      break
    default:
      if (id === current?.approvalId && result) finish(result.decision)
      else send({ id, error: { code: -32601, message: 'Method not found' } })
  }
}
