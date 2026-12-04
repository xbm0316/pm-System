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
import { parseRecordCommand, type RecordCommandScope, type RecordEdit } from '../lib/recordCommands'
import { matchTodoTitle, parseTodoCommand, type TodoCommand } from '../lib/todoCommands'
import { formatTodoDueAt, getTodoStatus, todoStatuses, workspaceTodoActions, type Todo } from '../lib/todos'
import Icon from './Icon'
import TodoCommandLauncher from './TodoCommandLauncher'
import './todo-command.css'

type Change = Extract<TodoCommand, { kind: 'change' }>['change']
type Selection = { kind: 'todo'; change: Change } | { kind: 'record'; edit: RecordEdit }
type CandidateChoice = { ids: string[]; selection: Selection }

type Turn = {
  id: number
  command?: string
  reply?: string
  error?: boolean
  results?: { ids: string[]; trash: boolean }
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

const examples = [
  { label: '查看今日待办', command: '今天有哪些事要做？' },
  { label: '新增待办', command: '我今天要完成的事情是：核对退款流程' },
  { label: '修改截止时间', command: '把「核对退款流程」改到周五 17:00' },
  { label: '查看回收站', command: '查看回收站' },
]
const resultLimit = 12
const dateError = '没有识别出截止时间。可用「明天下午四点」或「2026-12-08 16:00」。'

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
    if (open && log) log.scrollTop = log.scrollHeight
  }, [open, turns, choice])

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
      reply(turn, { reply: module && error instanceof Error ? error.message : '保存未完成。请检查最新的待办数据后重试。', error: true })
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  function applyChange(turn: number, id: string, change: Change) {
    setChoice(null)
    const item = todoById.get(id)
    if (!item || (item.deletedAt !== undefined) !== (change.kind === 'restore')) return reply(turn, { reply: '这条待办已变更。请重新查询后再试。', error: true })
    const title = `「${item.title}」`
    switch (change.kind) {
      case 'trash': return void save(turn, () => actions.trashTodo(id), `已将${title}移入回收站。`, id)
      case 'restore': return void save(turn, () => actions.restoreTodo(id), `已恢复${title}。`)
      case 'complete': return item.completedAt === undefined
        ? void save(turn, () => actions.completeTodo(id), `已完成${title}。`)
        : reply(turn, { reply: `${title}已经完成。` })
      case 'reopen': return item.completedAt !== undefined
        ? void save(turn, () => actions.reopenTodo(id), `已将${title}标为未完成。`)
        : reply(turn, { reply: `${title}当前未完成。` })
      case 'reschedule': {
        const { dueAt } = change
        if (dueAt === undefined) return reply(turn, { reply: dateError, error: true })
        return void save(turn, () => actions.saveTodo({ title: item.title, content: item.content, dueAt }, id), `已将${title}的截止时间改为 ${formatTodoDueAt(dueAt)}。`)
      }
      case 'rename': return void save(turn, () => actions.saveTodo({ title: change.text, content: item.content, dueAt: item.dueAt }, id), `已将${title}改名为「${change.text}」。`)
      case 'append':
      case 'replace': {
        return void save(turn, () => actions.saveTodo({
          title: item.title, dueAt: item.dueAt,
          content: appendPlainTextToRichText(change.kind === 'append' ? item.content : '', change.text),
        }, id), change.kind === 'append' ? `已补充${title}的内容。` : `已替换${title}的内容。`)
      }
    }
  }

  function submit(command: string) {
    if (busy.current) return
    const now = Date.now()
    const turn = addTurn(command)
    setSuggestion(null)
    setChoice(null)
    if (module) {
      const intent = parseRecordCommand(command, module)
      if (!intent) return reply(turn, { reply: `没识别出这条${label}。可以试试「查看${module.noun}」或下方的编辑示例。`, error: true })
      if (intent.kind === 'query') {
        const search = intent.term.toLocaleLowerCase('zh-CN')
        const matches = search ? module.records.filter((row) => {
          if (`${row.title} ${row.detail ?? ''}`.toLocaleLowerCase('zh-CN').includes(search)) return true
          const content = typeof row.searchable === 'function' ? row.searchable() : row.searchable
          return content?.toLocaleLowerCase('zh-CN').includes(search)
        }) : module.records
        const exact = matches.filter((row) => row.title.toLocaleLowerCase('zh-CN') === search)
        const target = exact.length ? exact : matches
        if (intent.open && search && target.length === 1) {
          const item = target[0]
          reply(turn, { reply: `已打开「${item.title}」。` })
          close(false)
          module.open(item)
          return
        }
        return replyResults(turn, matches.map((row) => row.id))
      }
      const { matches } = matchTodoTitle(module.records, intent.target, module.currentId)
      if (!matches.length) return reply(turn, { reply: `在当前模块找不到「${intent.target}」。`, error: true })
      const selection = { kind: 'record' as const, edit: intent.edit }
      if (matches.length === 1) return applySelection(turn, matches[0].id, selection)
      selectCandidate(turn, matches, selection)
      return
    }

    const parsed = parseTodoCommand(command, now)
    if (!parsed) return reply(turn, { reply: '没识别出这条指令。试试「我今天要完成的事情是：发报价单」或「今天有哪些事要做？」。', error: true })

    if (parsed.kind === 'create') {
      const { dueAt, title } = parsed
      if (dueAt === undefined) return reply(turn, { reply: dateError, error: true })
      return void save(turn, () => actions.saveTodo({ title, content: '', dueAt }), `已新增「${title}」，截止 ${formatTodoDueAt(dueAt)}。`)
    }

    const available = todos.filter((item) => (item.deletedAt !== undefined) === (parsed.kind === 'query' ? parsed.filter === 'trash' : parsed.change.kind === 'restore'))
    if (parsed.kind === 'query') {
      const term = parsed.term.toLocaleLowerCase('zh-CN')
      const results = available.filter((item) => {
        if (parsed.filter === 'open' && item.completedAt !== undefined) return false
        if (parsed.filter === 'done' && item.completedAt === undefined) return false
        if (parsed.filter === 'overdue' && getTodoStatus(item, now) !== 'overdue') return false
        if (parsed.dueDay && (item.dueAt < parsed.dueDay[0] || item.dueAt >= parsed.dueDay[1])) return false
        return !term || item.title.toLocaleLowerCase('zh-CN').includes(term) || richTextPlainText(item.content).toLocaleLowerCase('zh-CN').includes(term)
      }).sort((a, b) => (b.deletedAt ?? b.createdAt ?? 0) - (a.deletedAt ?? a.createdAt ?? 0))
      if (parsed.open && parsed.term) {
        const { matches } = matchTodoTitle(results, parsed.term)
        const target = matches.length ? matches : results
        if (target.length === 1) {
          const item = target[0]
          reply(turn, { reply: `已打开「${item.title}」。` })
          close(false)
          onOpenDetails(item.id)
          return
        }
      }
      return replyResults(turn, results.map((item) => item.id), parsed.filter === 'trash')
    }

    const { matches, exact } = matchTodoTitle(available, parsed.target, selectedId)
    if (!matches.length) return reply(turn, { reply: `找不到「${parsed.target}」。可以输入待办标题，或从待办详情打开指令框。`, error: true })
    if (exact && matches.length === 1) return applyChange(turn, matches[0].id, parsed.change)
    selectCandidate(turn, matches, { kind: 'todo', change: parsed.change })
  }

  function replyResults(turn: number, ids: string[], trash = false) {
    const noun = module?.noun ?? '待办'
    const count = ids.length
    const message = count === 0 ? `没有符合条件的${noun}。` : `找到 ${count} 条${noun}${count > resultLimit ? `，显示前 ${resultLimit} 条` : ''}。`
    reply(turn, { reply: message, results: { ids: ids.slice(0, resultLimit), trash } })
  }

  function selectCandidate(turn: number, matches: { id: string }[], selection: Selection) {
    setChoice({ ids: matches.slice(0, resultLimit).map((item) => item.id), selection })
    reply(turn, { reply: `你指的是哪条${module?.noun ?? '待办'}？` })
  }

  function applySelection(turn: number, id: string, selection: Selection) {
    if (selection.kind === 'todo') return applyChange(turn, id, selection.change)
    if (!module) return
    setChoice(null)
    const item = recordsById.get(id)
    if (!item) return reply(turn, { reply: '这条记录已变更。请重新查询后再试。', error: true })
    const edit = selection.edit
    const message = edit.field === '追加内容' ? `已补充「${item.title}」的内容。`
      : `已更新「${item.title}」的${edit.field === '改期' ? '日期' : edit.field}。`
    void save(turn, async () => { await module.apply(id, edit); return true }, message)
  }

  function renderResult(id: string, selection?: Selection, canRestore = selection?.kind === 'todo' && selection.change.kind === 'restore') {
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
    if (!item || (item.deletedAt !== undefined) !== canRestore) return null
    const status = todoStatuses.find((entry) => entry.id === getTodoStatus(item, Date.now()))?.title
    return <ClickableCard key={id} isDisabled={saving} padding={2} label={selection ? `选择 ${item.title}` : canRestore ? `恢复 ${item.title}` : `查看 ${item.title}`} onClick={() => {
      if (busy.current) return
      if (selection) applySelection(addTurn(), id, selection)
      else if (canRestore) applyChange(addTurn(), id, { kind: 'restore' })
      else { close(false); onOpenDetails(id) }
    }}>
      <Text display="block">{item.title}</Text>
      <Text type="supporting" color="secondary" display="block">{canRestore ? '回收站 · 点击恢复' : `${status} · 截止 ${formatTodoDueAt(item.dueAt)}`}</Text>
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
            <IconButton label={`关闭${label}`} icon={<Icon name="close" size={16} />} variant="ghost" size="sm" onClick={() => close()} />
          </HStack>
        </div>
        {context && <div className="todo-command-context">
          <Text type="supporting" color="secondary">{context}</Text>
        </div>}
        <div className="todo-command-history" ref={history} tabIndex={turns.length ? 0 : undefined} aria-label="指令记录">
          {!turns.length ? <div className="todo-command-welcome">
            <Heading level={3} accessibilityLevel={3}>{module ? `你想处理哪条${module.noun}？` : '今天先处理哪条待办？'}</Heading>
            <div className="todo-command-examples" aria-label="示例指令">
              {(module?.examples ?? examples).map((example) => <Button key={example.command} label={example.label} variant="secondary" size="sm"
                onClick={() => setSuggestion(example)} />)}
            </div>
          </div> : <VStack gap={3}>
            {turns.map((turn) => <VStack key={turn.id} gap={2}>
              {turn.command && <div className="todo-command-message"><Card padding={2}><Text>{turn.command}</Text></Card></div>}
              {turn.error && turn.reply ? <Banner status="error" title={turn.reply} /> : <div role="status"><Text>{turn.reply ?? '正在保存…'}</Text></div>}
              {turn.results?.ids.map((id) => renderResult(id, undefined, turn.results?.trash))}
              {turn.undo && todoById.get(turn.undo)?.deletedAt !== undefined && <HStack>
                <Button label="撤销删除" size="sm" variant="secondary" isDisabled={saving} onClick={() => applyChange(addTurn(), turn.undo!, { kind: 'restore' })} />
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
