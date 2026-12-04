import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { ClickableCard } from '@astryxdesign/core/ClickableCard'
import { DateTimeInput, type ISODateTimeString } from '@astryxdesign/core/DateTimeInput'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { IconButton } from '@astryxdesign/core/IconButton'
import { HStack, Layout, LayoutContent, LayoutHeader, VStack } from '@astryxdesign/core/Layout'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Heading, Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Toolbar } from '@astryxdesign/core/Toolbar'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { formatTodoDueAt, getTodoStatus, groupTodos, type Todo, type TodoFields } from '../lib/todos'
import { dateKey } from './DatePicker'
import Icon from './Icon'
import RichTextField, { RichTextContent } from './RichTextField'
import { richTextPlainText } from '../lib/richText'
import WorkspaceDialog, { WorkspaceDialogActions } from './WorkspaceDialog'
import { OperationsCanvasCard, OperationsCanvasGroup, useOperationsCanvas, type CanvasPoint, type OperationsView } from './OperationsCanvas'
import { canvasPosition, useCanvasLinks } from './OperationsCanvasLinks'

interface Props {
  todos: Todo[]
  searchQuery: string
  error: string
  onOpenDetails: (id: string) => void
  onSave: (fields: TodoFields, id?: string) => Promise<string | null>
  onDelete: (id: string) => Promise<boolean>
  onComplete: (id: string) => Promise<boolean>
  operationsView?: OperationsView
  showCreateButton?: boolean
  createRequested?: boolean
  onCreateHandled?: () => void
}

interface Draft {
  id?: string
  title: string
  content: string
  dueAt: ISODateTimeString | undefined
}

const todoKey = (id: string) => `todo:${id}`
const freeTodoKey = (id: string) => `free-todo:${id}`

function newDraft(): Draft {
  return { title: '', content: '', dueAt: `${dateKey(new Date())}T23:59` as ISODateTimeString }
}

export function TodoDetailDialog({ todo, onClose, onCommand }: { todo: Todo; onClose: () => void; onCommand?: () => void }) {
  return <WorkspaceDialog title="待办详情" onClose={onClose} purpose="info" className="todo-dialog"
    actions={onCommand && <Button label="用指令处理" variant="secondary" onClick={onCommand} />}>
    <dl className="todo-details">
      <div><dt>标题</dt><dd>{todo.title}</dd></div>
      <div><dt>完成时间</dt><dd><time dateTime={new Date(todo.dueAt).toISOString()}>{formatTodoDueAt(todo.dueAt)}</time></dd></div>
      <div><dt>内容</dt><dd>{todo.content ? <RichTextContent value={todo.content} /> : '未填写内容'}</dd></div>
    </dl>
  </WorkspaceDialog>
}

export default function TodoWorkspace({
  todos, searchQuery, error, onOpenDetails, onSave, onDelete, onComplete,
  operationsView, showCreateButton = !operationsView, createRequested, onCreateHandled,
}: Props) {
  const canvas = useOperationsCanvas()
  const board = useRef<HTMLDivElement>(null)
  const draftPoint = useRef<CanvasPoint | null>(null)
  const [placement, setPlacement] = useState<{ id: string; at: CanvasPoint } | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Todo | null>(null)
  const [saving, setSaving] = useState(false)
  const [dateInvalid, setDateInvalid] = useState(false)
  const titleInput = useRef<HTMLInputElement>(null)
  const canSave = Boolean(draft?.title.trim() && draft.dueAt && !dateInvalid)
  const query = searchQuery.trim().toLocaleLowerCase()
  const visible = todos.filter((item) => !query || `${item.title} ${richTextPlainText(item.content)}`.toLocaleLowerCase().includes(query))
  const now = Date.now()
  const isCanvas = operationsView === 'canvas'
  const groups = groupTodos(visible, now)
  const detached = canvas ? visible.filter((todo) => canvas.positions[freeTodoKey(todo.id)]) : []

  function findCard(key: string) {
    return board.current?.querySelector<HTMLElement>(`[data-canvas-card="${CSS.escape(key)}"]`)
  }

  const links = useCanvasLinks((id) => {
    const at = canvas?.positions[freeTodoKey(id)]
    if (!at) return
    setPlacement({ id, at })
    canvas?.savePosition(freeTodoKey(id), null)
  }, (id, status) => {
    const todo = todos.find((item) => item.id === id)
    return Boolean(todo && getTodoStatus(todo, now) === status)
  })

  useLayoutEffect(() => {
    if (!placement || !canvas) return
    const key = todoKey(placement.id)
    const at = canvasPosition(findCard(key), canvas)
    if (!at) return
    const offset = canvas.positions[key] ?? { x: 0, y: 0 }
    canvas.savePosition(key, { x: offset.x + placement.at.x - at.x, y: offset.y + placement.at.y - at.y })
    setPlacement(null)
  }, [canvas, placement])

  function openDraft(value: Draft, point: CanvasPoint | null = null) {
    draftPoint.current = point
    setDateInvalid(false)
    setDraft(value)
  }

  useEffect(() => {
    if (!createRequested) return
    openDraft(newDraft())
    onCreateHandled?.()
  }, [createRequested, onCreateHandled])

  useEffect(() => {
    if (!canvas?.creation) return
    openDraft(newDraft(), canvas.creation.at)
    canvas.clearCreation()
  }, [canvas])

  function editTodo(todo: Todo) {
    const due = new Date(todo.dueAt)
    const time = [due.getHours(), due.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':')
    openDraft({ id: todo.id, title: todo.title, content: todo.content, dueAt: `${dateKey(due)}T${time}` as ISODateTimeString })
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft?.dueAt || !canSave || saving || event.currentTarget.querySelector('[aria-invalid="true"]')) return
    const dueAt = new Date(draft.dueAt).getTime()
    if (!Number.isFinite(dueAt)) return
    const keepOpen = !draft.id && (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'continue'
    setSaving(true)
    const saved = await onSave({ title: draft.title.trim(), content: draft.content.trim(), dueAt }, draft.id)
    setSaving(false)
    if (!saved) return
    const at = draftPoint.current
    if (at && !draft.id) canvas?.savePosition(freeTodoKey(saved), at)
    if (keepOpen) {
      openDraft(newDraft(), at && { x: at.x + 32, y: at.y + 32 })
      titleInput.current?.focus()
    } else setDraft(null)
  }

  function renderCard(item: Todo, floating = false) {
    return <OperationsCanvasCard key={item.id} id={floating ? freeTodoKey(item.id) : todoKey(item.id)} label={item.title}
      floatingAt={floating ? canvas?.positions[freeTodoKey(item.id)] : undefined}>
      <ClickableCard padding={3} className="astryx-todos__card" data-operation-record={todoKey(item.id)} label={`查看详情 ${item.title}`} onClick={() => onOpenDetails(item.id)}>
        <VStack gap={2}>
          <Heading level={4} accessibilityLevel={3}>{item.title}</Heading>
          <Text type="supporting" color="secondary"><time dateTime={new Date(item.dueAt).toISOString()}>{formatTodoDueAt(item.dueAt)}</time></Text>
          {item.content && <Text type="supporting" color="secondary" maxLines={3}>{richTextPlainText(item.content)}</Text>}
          <HStack gap={1} hAlign="end" wrap="wrap">
            <IconButton label={`编辑 ${item.title}`} size="sm" variant="ghost" icon={<Icon name="edit" size={14} />} onClick={() => editTodo(item)} />
            <IconButton label={`删除 ${item.title}`} size="sm" variant="ghost" icon={<Icon name="trash" size={14} />} onClick={() => setDeleteTarget(item)} />
            {item.completedAt === undefined && <Button size="sm" variant="secondary" label="完成" aria-label={`完成 ${item.title}`} onClick={() => { void onComplete(item.id) }} />}
          </HStack>
        </VStack>
      </ClickableCard>
      {links.linkButton(item.id, item.title)}
    </OperationsCanvasCard>
  }

  return <div ref={board} className="todo-workspace astryx-todos" data-operations-view={operationsView} onPointerMove={links.updatePointer}>
    <Layout
      header={isCanvas ? undefined : <LayoutHeader hasDivider padding={4}>
        <Toolbar label="待办操作" gap={2}
          startContent={<><Heading level={3} accessibilityLevel={1}>待办事项</Heading><Badge label={visible.length} variant="neutral" /></>}
          endContent={showCreateButton ? <Button label="新增待办" variant="primary" icon={<Icon name="plus" size={16} />} onClick={() => openDraft(newDraft())} /> : undefined}
        />
      </LayoutHeader>}
      content={<LayoutContent padding={isCanvas ? 0 : 4}>
        {error && !draft && !deleteTarget && <Banner status="error" title={error} />}
        <div className="astryx-todos__columns">
          {groups.map(({ id, title, items, variant }) => {
            const cards = items.filter((item) => !canvas?.positions[freeTodoKey(item.id)])
            return <section className="astryx-todos__section" key={id} aria-label={title}>
              <OperationsCanvasGroup listClassName={cards.length ? 'todo-grid' : undefined}
                movementId={isCanvas ? `todo-status:${id}` : undefined} headingLabel={title} {...links.targetProps(id)}
                onDisconnect={isCanvas ? (key) => {
                  const at = canvasPosition(findCard(key), canvas)
                  if (at) canvas?.savePosition(freeTodoKey(key.slice('todo:'.length)), at)
                } : undefined} heading={
                  <HStack gap={2} vAlign="center">
                    <span aria-hidden="true"><StatusDot label={title} variant={variant} /></span>
                    <Heading level={4} accessibilityLevel={2} data-operation-record={`todo-status:${id}`}>{title}</Heading>
                    <Badge label={cards.length} variant={id === 'done' ? 'green' : variant === 'error' ? 'error' : 'neutral'} />
                  </HStack>
                }>
                {cards.map((item) => renderCard(item))}
                {!isCanvas && !cards.length && <EmptyState isCompact title={query ? '暂无匹配的待办事项' : `暂无${title}的待办事项`} />}
              </OperationsCanvasGroup>
            </section>
          })}
        </div>
      </LayoutContent>}
    />
    {detached.map((item) => renderCard(item, true))}
    {links.preview}
    {draft && <WorkspaceDialog title={draft.id ? '编辑待办' : '新增待办'} onClose={() => !saving && setDraft(null)} className="todo-dialog">
      <form className="app-dialog-form" onSubmit={save}>
        <VStack gap={3}>
          <TextInput ref={titleInput} label="标题" isRequired hasAutoFocus value={draft.title} onChange={(title) => setDraft({ ...draft, title })} />
          <DateTimeInput label="完成时间" isRequired hourFormat="24h" weekStartsOn="mon" width="100%" value={draft.dueAt}
            onChange={(dueAt) => setDraft({ ...draft, dueAt })} onEntryErrorChange={(entryError) => setDateInvalid(Boolean(entryError))} />
          <RichTextField label="内容" value={draft.content} placeholder="补充待办内容" onChange={(content) => setDraft({ ...draft, content })} />
          {error && <Banner status="error" title={error} />}
        </VStack>
        <WorkspaceDialogActions>
          <Button label="取消" variant="secondary" isDisabled={saving} onClick={() => setDraft(null)} />
          <Button label="保存" variant="primary" type="submit" isDisabled={!canSave || saving} />
          {!draft.id && <Button label="连续保存" variant="ghost" type="submit" value="continue" isDisabled={!canSave || saving} />}
        </WorkspaceDialogActions>
      </form>
    </WorkspaceDialog>}
    {deleteTarget && <WorkspaceDialog title="确认删除待办？" onClose={() => !saving && setDeleteTarget(null)} purpose="info">
      <div className="app-dialog-form">
        <Text>删除「{deleteTarget.title}」后无法恢复。</Text>
        {error && <Banner status="error" title={error} />}
        <WorkspaceDialogActions>
          <Button label="取消" variant="secondary" isDisabled={saving} onClick={() => setDeleteTarget(null)} />
          <Button label="确认删除" variant="destructive" isLoading={saving} onClick={() => {
            setSaving(true)
            void onDelete(deleteTarget.id).then((saved) => {
              setSaving(false)
              if (saved) setDeleteTarget(null)
            })
          }} />
        </WorkspaceDialogActions>
      </div>
    </WorkspaceDialog>}
  </div>
}
