import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { ClickableCard } from '@astryxdesign/core/ClickableCard'
import { Drawer } from '@astryxdesign/core/Drawer'
import { IconButton } from '@astryxdesign/core/IconButton'
import { HStack, VStack } from '@astryxdesign/core/Layout'
import { Heading, Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { appendPlainTextToRichText, richTextPlainText } from '../lib/richText'
import { commandExamples, commandTime, dateValue, parseRecordCommand, type CommandRecord, type RecordCommandScope, type RecordEdit } from '../lib/recordCommands'
import { commandDay } from '../lib/todoDates'
import { formatTodoDueAt, getTodoStatus, todoStatuses, workspaceTodoActions, type Todo } from '../lib/todos'
import Icon from './Icon'
import TodoCommandLauncher from './TodoCommandLauncher'
import './todo-command.css'

type Selection = { kind: 'delete' } | { kind: 'edit'; edit: RecordEdit }
type CandidateChoice = { ids: string[]; selection: Selection }

type Turn = {
  id: number
  command?: string
  reply?: string
  error?: boolean
  results?: string[]
  undo?: string
}

interface Props {
  workspaceKey: string
  todos: Todo[]
  visible: boolean
  target: string | null | undefined
  onOpen: () => void
  onClose: () => void
  onOpenDetails: (id: string) => void
  actions: ReturnType<typeof workspaceTodoActions>
  module?: RecordCommandScope
}

const todoScope = { noun: '待办', aliases: ['待办事项'] }
const resultLimit = 12

function TodoCommandComposer({ open, label, saving, suggestion, onSubmit }: {
  open: boolean; label: string; saving: boolean; suggestion: { command: string } | null; onSubmit: (command: string) => void
}) {
  const [input, setInput] = useState('')
  const textArea = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { if (open) setInput('') }, [open])
  useLayoutEffect(() => {
    if (!suggestion) return
    setInput(suggestion.command)
    textArea.current?.focus()
  }, [suggestion])
  return <form className="todo-command-compose" onSubmit={(event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const command = input.trim()
    if (!command || saving) return
    setInput('')
    onSubmit(command)
  }}>
    <TextArea ref={textArea} label={label} isLabelHidden hasAutoFocus width="100%" value={input} rows={2} htmlMaxLength={1000}
      controlClassName="todo-command-input" placeholder={`输入一条${label}…`} onChange={setInput} onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
        event.preventDefault()
        event.currentTarget.closest('form')?.requestSubmit()
      }} />
    <IconButton label="发送指令" icon={<Icon name="arrowUp" size={18} />} variant="primary" type="submit"
      className="todo-command-send" isDisabled={!input.trim() || saving} isLoading={saving} />
  </form>
}

export default function TodoCommandDialog({ workspaceKey, todos, visible, target, onOpen, onClose, onOpenDetails, actions, module }: Props) {
  const [suggestion, setSuggestion] = useState<{ command: string } | null>(null)
  const [showGuide, setShowGuide] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [choice, setChoice] = useState<CandidateChoice | null>(null)
  const [saving, setSaving] = useState(false)
  const [reaction, setReaction] = useState(0)
  const busy = useRef(false)
  const nextTurn = useRef(0)
  const history = useRef<HTMLDivElement>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDialogElement>(null)
  const returnFocus = useRef(false)
  const panelId = useId()
  const open = visible && target !== undefined
  const label = module?.label ?? '待办指令'
  const noun = module?.noun ?? todoScope.noun
  const examples = commandExamples(noun, noun === todoScope.noun ? '截止时间' : '名称', noun === todoScope.noun ? '明天' : '新名称', !module || module.canFilterPending)
  const todoById = useMemo(() => new Map(todos.map((item) => [item.id, item])), [todos])
  const recordsById = useMemo(() => new Map(module?.records.map((item) => [item.id, item])), [module?.records])
  const selected = target ? todoById.get(target) : undefined
  const selectedId = selected?.deletedAt === undefined ? selected?.id : undefined
  const currentRecord = module?.currentId ? recordsById.get(module.currentId) : undefined
  const context = module
    ? [module.context, currentRecord && `当前${module.noun} · ${currentRecord.title}`].filter(Boolean).join(' / ')
    : selectedId ? `当前待办 · ${selected?.title}` : undefined

  useLayoutEffect(() => {
    const log = history.current
    if (open && log) log.scrollTop = showGuide ? 0 : log.scrollHeight
  }, [open, turns, choice, showGuide])

  function addTurn(command?: string) {
    const id = ++nextTurn.current
    setTurns((previous) => [...previous.slice(-19), { id, command }])
    return id
  }

  function reply(id: number, result: Omit<Turn, 'id' | 'command'>) {
    setTurns((previous) => previous.map((turn) => turn.id === id ? { id, command: turn.command, ...result } : turn))
  }

  const close = useCallback((focusLauncher = true) => {
    returnFocus.current = focusLauncher
    setChoice(null)
    setSuggestion(null)
    onClose()
  }, [onClose])

  useEffect(() => {
    if (!open) {
      if (returnFocus.current) launcher.current?.focus({ preventScroll: true })
      returnFocus.current = false
      return
    }
    function dismissOutside(event: MouseEvent) {
      if (event.composedPath().some((element) => element === panel.current || element === launcher.current)) return
      close(false)
    }
    document.addEventListener('click', dismissOutside, true)
    return () => document.removeEventListener('click', dismissOutside, true)
  }, [open, close])

  async function save(turn: number, run: () => Promise<boolean | string | null>, message: string, undo?: string) {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    try {
      if (!await run()) throw new Error('save failed')
      setReaction(turn)
      if (undo) setTurns((previous) => previous.map((item) => item.undo === undo ? { ...item, undo: undefined } : item))
      reply(turn, { reply: message, undo })
    } catch (error) {
      reply(turn, { reply: error instanceof Error && error.message !== 'save failed' ? error.message : '保存未完成，请检查最新数据后重试。', error: true })
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  function applySelection(turn: number, id: string, selection: Selection) {
    setChoice(null)
    if (module) {
      const record = recordsById.get(id)
      if (!record) return reply(turn, { reply: '这条记录已变更，请重新查询。', error: true })
      if (selection.kind === 'delete') return void save(turn, async () => { await module.remove(id); return true }, '已删除「' + record.title + '」。')
      return void save(turn, async () => { await module.apply(id, selection.edit); return true }, '已修改「' + record.title + '」的' + selection.edit.field + '。')
    }
    const item = todoById.get(id)
    if (!item || item.deletedAt !== undefined) return reply(turn, { reply: '这条待办已变更，请重新查询。', error: true })
    const title = '「' + item.title + '」'
    if (selection.kind === 'delete') return void save(turn, () => actions.trashTodo(id), '已将' + title + '移入回收站。', id)

    const { field, text } = selection.edit
    if (field === '状态') {
      if (text === '已完成' || text === '完成') return void save(turn, () => actions.completeTodo(id), '已完成' + title + '。')
      if (text === '未完成') return void save(turn, () => actions.reopenTodo(id), '已将' + title + '标为未完成。')
      return reply(turn, { reply: '状态可填写「已完成」或「未完成」。', error: true })
    }
    if (['时间', '日期', '截止时间', '截止日期'].includes(field)) {
      try {
        const dueAt = commandTime(text).at
        return void save(turn, () => actions.saveTodo({ title: item.title, content: item.content, dueAt }, id), '已将' + title + '的截止时间改为 ' + formatTodoDueAt(dueAt) + '。')
      } catch (error) {
        return reply(turn, { reply: error instanceof Error ? error.message : '时间格式有误。', error: true })
      }
    }
    if (field === '名称' || field === '标题') {
      return void save(turn, () => actions.saveTodo({ title: text, content: item.content, dueAt: item.dueAt }, id), '已将' + title + '改名为「' + text + '」。')
    }
    if (field === '内容' || field === '正文') {
      return void save(turn, () => actions.saveTodo({ title: item.title, content: appendPlainTextToRichText('', text), dueAt: item.dueAt }, id), '已更新' + title + '的内容。')
    }
    return reply(turn, { reply: '待办可修改名称、内容、截止时间和状态。', error: true })
  }

  function restoreTodo(id: string) {
    if (busy.current) return
    const item = todoById.get(id)
    if (item?.deletedAt === undefined) return
    const turn = addTurn()
    void save(turn, () => actions.restoreTodo(id), '已恢复「' + item.title + '」。')
  }

  function submit(command: string) {
    if (busy.current) return
    const turn = addTurn(command)
    setSuggestion(null)
    setChoice(null)
    setShowGuide(false)
    const intent = parseRecordCommand(command, module ?? todoScope)
    if (!intent) {
      setShowGuide(true)
      return reply(turn, { reply: '请按弹窗里的句式填写指令。', error: true })
    }

    try {
      if (intent.kind === 'create') {
        const { at } = commandTime(intent.time)
        const message = '已新增「' + intent.title + '」。'
        if (module) return void save(turn, async () => { await module.create(intent.title, at); return true }, message)
        return void save(turn, () => actions.saveTodo({ title: intent.title, content: '', dueAt: at }),
          '已新增「' + intent.title + '」，截止 ' + formatTodoDueAt(at) + '。')
      }

      const records = module?.records ?? todos.filter((item) => item.deletedAt === undefined).map((item): CommandRecord => ({
        id: item.id, title: item.title, time: item.dueAt, pending: item.completedAt === undefined,
        searchable: () => richTextPlainText(item.content),
      }))
      if (intent.kind === 'query') {
        if (intent.pending && module && !module.canFilterPending) {
          return reply(turn, { reply: '当前模块没有完成状态，请按名称或时间查看。', error: true })
        }
        const time = intent.time ? commandTime(intent.time) : undefined
        const day = time && commandDay(time.at)
        const calendarDate = time && dateValue(time.at)
        const term = intent.term.toLowerCase()
        const matches = records.filter((record) => {
          if (intent.pending && !record.pending) return false
          if (time && day) {
            const recorded = record.time
            if (typeof recorded === 'string') {
              if (recorded.slice(0, 10) !== calendarDate) return false
            } else if (recorded === undefined || (time.dayOnly
              ? recorded < day[0] || recorded >= day[1]
              : recorded < time.at || recorded >= time.at + 60_000)) return false
          }
          if (!term || record.title.toLowerCase().includes(term) || record.detail?.toLowerCase().includes(term)) return true
          const body = typeof record.searchable === 'function' ? record.searchable() : record.searchable
          return body?.toLowerCase().includes(term) ?? false
        })
        return replyResults(turn, matches.map((record) => record.id))
      }

      const title = intent.target.toLowerCase()
      const matches = records.filter((record) => record.title.toLowerCase() === title)
      if (!matches.length) return reply(turn, { reply: '找不到标题为「' + intent.target + '」的' + noun + '。', error: true })
      const selection: Selection = intent.kind === 'delete' ? { kind: 'delete' } : { kind: 'edit', edit: intent.edit }
      if (matches.length === 1) return applySelection(turn, matches[0].id, selection)
      setChoice({ ids: matches.slice(0, resultLimit).map((record) => record.id), selection })
      return reply(turn, { reply: '有多条同名' + noun + '，请选择要操作的记录。' })
    } catch (error) {
      return reply(turn, { reply: error instanceof Error ? error.message : '指令执行未完成。', error: true })
    }
  }

  function replyResults(turn: number, ids: string[]) {
    const count = ids.length
    const message = count === 0 ? '没有符合条件的' + noun + '。'
      : '找到 ' + count + ' 条' + noun + (count > resultLimit ? '，显示前 ' + resultLimit + ' 条' : '') + '。'
    reply(turn, { reply: message, results: ids.slice(0, resultLimit) })
  }

  function renderResult(id: string, selection?: Selection) {
    if (module) {
      const record = recordsById.get(id)
      if (!record) return null
      return <ClickableCard key={id} isDisabled={saving} padding={2} label={`${selection ? '选择' : '查看'} ${record.title}`} onClick={() => {
        if (busy.current) return
        if (selection) applySelection(addTurn(), id, selection)
        else { close(false); module.open(record) }
      }}>
        <Text display="block">{record.title}</Text>
        {record.detail && <Text type="supporting" color="secondary" display="block">{record.detail}</Text>}
      </ClickableCard>
    }
    const item = todoById.get(id)
    if (!item || item.deletedAt !== undefined) return null
    const status = todoStatuses.find((entry) => entry.id === getTodoStatus(item, Date.now()))?.title
    return <ClickableCard key={id} isDisabled={saving} padding={2} label={selection ? `选择 ${item.title}` : `查看 ${item.title}`} onClick={() => {
      if (busy.current) return
      if (selection) applySelection(addTurn(), id, selection)
      else { close(false); onOpenDetails(id) }
    }}>
      <Text display="block">{item.title}</Text>
      <Text type="supporting" color="secondary" display="block">{`${status} · 截止 ${formatTodoDueAt(item.dueAt)}`}</Text>
    </ClickableCard>
  }

  if (!visible) return null
  return <>
    <TodoCommandLauncher workspaceKey={workspaceKey} button={launcher} panelId={panelId} label={label} open={open}
      onActivate={open ? () => close() : onOpen} saving={saving} reaction={reaction} />
    <Drawer ref={panel} id={panelId} isOpen={open} onOpenChange={(isOpen) => { if (!isOpen) close() }} label={label}
      side="end" width="var(--workspace-floating-drawer-width)" hasScrim={false} padding={0}
      className="workspace-floating-drawer todo-command-drawer" data-floating-drawer-open={open || undefined}>
      <div className="todo-command-panel">
        <div className="todo-command-header">
          <HStack hAlign="between" vAlign="center">
            <Heading level={4} accessibilityLevel={2}>{label}</Heading>
            <HStack gap={1} vAlign="center">
              {turns.length > 0 && <Button label="查看句式" size="sm" variant="ghost" aria-expanded={showGuide} onClick={() => setShowGuide((value) => !value)} />}
              <IconButton label={`关闭${label}`} icon={<Icon name="close" size={16} />} variant="ghost" size="sm" onClick={() => close()} />
            </HStack>
          </HStack>
        </div>
        {context && <div className="todo-command-context">
          <Text type="supporting" color="secondary">{context}</Text>
        </div>}
        <div className="todo-command-history" ref={history} tabIndex={turns.length ? 0 : undefined} aria-label="指令记录">
          {(showGuide || !turns.length) && <div className="todo-command-examples" aria-label="指令句式">
            {module?.calendarField && <Text type="supporting" color="secondary">时间对应{module.calendarField}，按日期保存和查询。</Text>}
            {examples.map((command) => <Button key={command} label={command} variant="secondary" size="sm"
              onClick={() => setSuggestion({ command })} />)}
          </div>}
          {turns.length > 0 && <VStack gap={3}>
            {turns.map((turn) => <VStack key={turn.id} gap={2}>
              {turn.command && <div className="todo-command-message"><Card padding={2}><Text>{turn.command}</Text></Card></div>}
              {turn.error && turn.reply ? <Banner status="error" title={turn.reply} /> : <div role="status"><Text>{turn.reply ?? '正在保存…'}</Text></div>}
              {turn.results?.map((id) => renderResult(id))}
              {turn.undo && todoById.get(turn.undo)?.deletedAt !== undefined && <HStack>
                <Button label="撤销删除" size="sm" variant="secondary" isDisabled={saving} onClick={() => restoreTodo(turn.undo!)} />
              </HStack>}
            </VStack>)}
            {choice?.ids.map((id) => renderResult(id, choice.selection))}
          </VStack>}
        </div>
        <TodoCommandComposer open={open} label={label} saving={saving} suggestion={suggestion} onSubmit={submit} />
      </div>
    </Drawer>
  </>
}
