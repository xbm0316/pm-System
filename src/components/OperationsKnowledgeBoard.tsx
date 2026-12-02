import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { ClickableCard } from '@astryxdesign/core/ClickableCard'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { HStack, Layout, LayoutContent, LayoutHeader, VStack } from '@astryxdesign/core/Layout'
import { Link } from '@astryxdesign/core/Link'
import { Selector } from '@astryxdesign/core/Selector'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Heading, Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import { Toolbar } from '@astryxdesign/core/Toolbar'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { uid } from '../lib/store'
import WorkspaceIcon from './Icon'
import WorkspaceDialog, { WorkspaceDialogActions } from './WorkspaceDialog'
import { canvasPosition, useCanvasLinks } from './OperationsCanvasLinks'
import { OperationsCanvasCard, OperationsCanvasGroup, useOperationsCanvas, type CanvasPoint, type OperationsView } from './OperationsCanvas'

type ResourceType = '账号' | '教程'

export interface TutorialType {
  id: string
  title: string
  description: string
  color: string
}

export interface TutorialCard {
  id: string
  typeId: string
  title: string
  description: string
  url: string
  source: string
  resourceType?: ResourceType
  account?: string
  password?: string
  goal: string
  steps: string
  outputs: string
  status: '未开始' | '学习中' | '已完成' | '待复习'
  notes: string
  attachments: string[]
  nextAction: string
  reviewDate: string
  createdAt?: number
  updatedAt: number
}

interface KnowledgeData {
  knowledgeTypes: TutorialType[]
  tutorialCards: TutorialCard[]
}

interface Props extends KnowledgeData {
  searchQuery: string
  onChange: (update: (data: KnowledgeData) => KnowledgeData) => Promise<void>
  view: OperationsView
  createRequested: boolean
  onCreateHandled: () => void
}

const columnColors = [
  { value: 'neutral', label: '中性灰' },
  { value: 'accent', label: '强调色' },
  { value: 'warning', label: '黄色' },
  { value: 'success', label: '绿色' },
  { value: 'error', label: '红色' },
] as const

const dragThreshold = 5
const detachedType = '__unassigned__'
const resourceKey = (id: string) => `resource:${id}`
const floatingKey = (id: string) => `free-resource:${id}`
const typeKey = (id: string) => `knowledge-type:${id}`

export function groupKnowledgeCards(types: TutorialType[], cards: TutorialCard[]) {
  const knownTypes = new Set(types.map(({ id }) => id))
  const groups = new Map<string, TutorialCard[]>()
  const ordered = [...cards].sort((a, b) => (b.createdAt ?? b.updatedAt) - (a.createdAt ?? a.updatedAt))
  for (const card of ordered) {
    const typeId = knownTypes.has(card.typeId) ? card.typeId : ''
    const group = groups.get(typeId)
    if (group) group.push(card)
    else groups.set(typeId, [card])
  }
  return groups
}

function columnColor(value: string, index: number) {
  const legacyColors = ['#0951c3', '#0e9b83', '#e39a26', '#df6d5c', '#bd5bb4']
  const legacyIndex = legacyColors.indexOf(value.toLowerCase())
  return columnColors.find((color) => color.value === value)?.value ?? columnColors[legacyIndex < 0 ? index % columnColors.length : legacyIndex].value
}

export default function OperationsKnowledgeBoard({ knowledgeTypes, tutorialCards, searchQuery, onChange, view, createRequested, onCreateHandled }: Props) {
  const toast = useToast()
  const canvas = useOperationsCanvas()
  const board = useRef<HTMLDivElement>(null)
  const [cardDraft, setCardDraft] = useState<TutorialCard | null>(null)
  const [typeDraft, setTypeDraft] = useState<TutorialType | null>(null)
  const [addAfterType, setAddAfterType] = useState(false)
  const [visiblePasswordId, setVisiblePasswordId] = useState<string | null>(null)
  const [showDraftPassword, setShowDraftPassword] = useState(false)
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null)
  const [dropColumn, setDropColumn] = useState<string | null>(null)
  const [deletion, setDeletion] = useState<{ kind: 'type' | 'card'; id: string; name: string } | null>(null)
  const dragStart = useRef<{ card: TutorialCard; x: number; y: number; moved: boolean } | null>(null)
  const draggedClick = useRef(false)
  const draftPoint = useRef<CanvasPoint | null>(null)
  const [placements, setPlacements] = useState<{ key: string; at: CanvasPoint; typeId?: string }[]>([])
  const links = useCanvasLinks(connectCard)

  const query = searchQuery.trim().toLocaleLowerCase()
  const assignedTypes = useMemo(() => new Set(knowledgeTypes.map((type) => type.id)), [knowledgeTypes])
  const cardsByType = useMemo(() => groupKnowledgeCards(knowledgeTypes, tutorialCards.filter((card) =>
    !query || `${card.title} ${card.description} ${card.notes} ${card.status}`.toLocaleLowerCase().includes(query)
  )), [knowledgeTypes, query, tutorialCards])
  const floatingCards = cardsByType.get('') ?? []
  const visibleCount = [...cardsByType.values()].reduce((count, cards) => count + cards.length, 0)

  function findNode(key: string) {
    const value = CSS.escape(key)
    return board.current?.querySelector<HTMLElement>(`[data-canvas-card="${value}"], [data-canvas-group="${value}"]`)
  }

  function positionOf(key: string) {
    return canvasPosition(findNode(key), canvas)
  }

  useLayoutEffect(() => {
    if (!placements.length || !canvas) return
    const pending = placements.filter(({ key, at, typeId }) => {
      const node = findNode(key)
      if (!node || (typeId && node.closest<HTMLElement>('[data-type-id]')?.dataset.typeId !== typeId)) return true
      const current = canvasPosition(node, canvas)
      if (!current) return true
      const offset = canvas.positions[key] ?? { x: 0, y: 0 }
      const x = Math.round(offset.x + at.x - current.x)
      const y = Math.round(offset.y + at.y - current.y)
      if (x !== offset.x || y !== offset.y) canvas.savePosition(key, { x, y })
      return false
    })
    if (pending.length !== placements.length) setPlacements(pending)
  }, [canvas, placements, tutorialCards, knowledgeTypes])

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      toast({ body: '链接已复制', isAutoHide: true, uniqueID: 'knowledge-copy-link' })
    } catch {
      toast({ type: 'error', body: '无法复制链接，请重试', isAutoHide: true, uniqueID: 'knowledge-copy-link' })
    }
  }

  function openCard(card: TutorialCard) {
    draftPoint.current = null
    setShowDraftPassword(false)
    setVisiblePasswordId(null)
    setCardDraft(card)
  }

  function addCard(typeId: string, at?: CanvasPoint) {
    openCard({ id: uid(), typeId, title: '', description: '', url: '', source: '', resourceType: '教程', account: '', password: '', goal: '', steps: '', outputs: '', status: '未开始', notes: '', attachments: [], nextAction: '', reviewDate: '', updatedAt: Date.now() })
    draftPoint.current = at ?? null
  }

  function addType(at?: CanvasPoint) {
    draftPoint.current = at ?? null
    setTypeDraft({ id: uid(), title: '', description: '', color: columnColor('', knowledgeTypes.length) })
  }

  useEffect(() => {
    if (!createRequested) return
    if (knowledgeTypes[0]) addCard(knowledgeTypes[0].id)
    else {
      setAddAfterType(true)
      addType()
    }
    onCreateHandled()
  }, [createRequested, knowledgeTypes, onCreateHandled])

  useEffect(() => {
    if (!canvas?.creation) return
    const { kind, at } = canvas.creation
    if (kind === 'type') addType(at)
    else addCard('', at)
    canvas.clearCreation()
  }, [canvas])

  function closeType() {
    draftPoint.current = null
    setTypeDraft(null)
    setAddAfterType(false)
  }

  function saveCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!cardDraft?.title.trim() || (cardDraft.resourceType === '账号' && (!cardDraft.account?.trim() || !cardDraft.password))) return
    const draft = cardDraft
    const existingCard = tutorialCards.find((card) => card.id === draft.id)
    const reassigned = existingCard && existingCard.typeId !== draft.typeId
    const at = draftPoint.current ?? (reassigned
      ? positionOf(assignedTypes.has(existingCard.typeId) ? resourceKey(draft.id) : floatingKey(draft.id))
      : null)
    const now = Date.now()
    onChange((data) => {
      const existing = data.tutorialCards.find((card) => card.id === draft.id)
      const saved = {
        ...draft,
        title: draft.title.trim(),
        account: draft.resourceType === '账号' ? draft.account?.trim() : '',
        password: draft.resourceType === '账号' ? draft.password : '',
        url: draft.url.trim(),
        createdAt: existing?.createdAt ?? existing?.updatedAt ?? now,
        updatedAt: now,
      }
      return {
        ...data,
        tutorialCards: existing
          ? data.tutorialCards.map((card) => card.id === saved.id ? saved : card)
          : [...data.tutorialCards, saved],
      }
    }).then(() => {
      if (at && draft.typeId) setPlacements([{ key: resourceKey(draft.id), typeId: draft.typeId, at }])
      else if (at) canvas?.savePosition(floatingKey(draft.id), at)
      setCardDraft(null)
    }, () => undefined)
  }

  function saveType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!typeDraft?.title.trim()) return
    const saved = { ...typeDraft, title: typeDraft.title.trim() }
    const at = draftPoint.current
    onChange((data) => ({
      ...data,
      knowledgeTypes: data.knowledgeTypes.some((type) => type.id === saved.id)
        ? data.knowledgeTypes.map((type) => type.id === saved.id ? saved : type)
        : [...data.knowledgeTypes, saved],
    })).then(() => {
      if (at) setPlacements([{ key: typeKey(saved.id), at }])
      closeType()
      if (addAfterType) addCard(saved.id)
    }, () => undefined)
  }

  function moveCard(cardId: string, typeId: string) {
    const now = Date.now()
    setVisiblePasswordId(null)
    return onChange((data) => ({
      ...data,
      tutorialCards: data.tutorialCards.map((card) => card.id === cardId && card.typeId !== typeId
        ? { ...card, typeId, createdAt: card.createdAt ?? card.updatedAt, updatedAt: now }
        : card),
    }))
  }

  function connectCard(cardId: string, typeId: string) {
    const card = tutorialCards.find((item) => item.id === cardId)
    if (!card || card.typeId === typeId) return
    const at = positionOf(assignedTypes.has(card.typeId) ? resourceKey(cardId) : floatingKey(cardId))
    const neighbors = [card.typeId, typeId].filter(Boolean).flatMap((group) =>
      (cardsByType.get(group) ?? []).flatMap((item) => {
        if (item.id === cardId) return []
        const key = resourceKey(item.id)
        const point = positionOf(key)
        return point ? [{ key, typeId: group, at: point }] : []
      }),
    )
    void moveCard(cardId, typeId).then(() => {
      if (at && typeId) neighbors.push({ key: resourceKey(cardId), typeId, at })
      else if (at) canvas?.savePosition(floatingKey(cardId), at)
      if (neighbors.length) setPlacements(neighbors)
    }, () => undefined)
  }

  function dropTarget(event: PointerEvent<HTMLElement>, card: TutorialCard) {
    const lane = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.knowledge-kanban__lane')
    return lane?.dataset.typeId && lane.dataset.typeId !== card.typeId ? lane.dataset.typeId : null
  }

  function startDrag(event: PointerEvent<HTMLElement>, card: TutorialCard) {
    draggedClick.current = false
    if (event.pointerType === 'touch' || event.button !== 0 || !(event.target instanceof Element) || event.target.closest('button, a')) return
    dragStart.current = { card, x: event.clientX, y: event.clientY, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function updateDrag(event: PointerEvent<HTMLElement>) {
    const start = dragStart.current
    if (!start) return
    if (!start.moved) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < dragThreshold) return
      start.moved = true
      setDraggedCardId(start.card.id)
    }
    setDropColumn(dropTarget(event, start.card))
  }

  function finishDrag(event: PointerEvent<HTMLElement>) {
    const start = dragStart.current
    if (start?.moved) {
      draggedClick.current = true
      if (event.type === 'pointerup') {
        const target = dropTarget(event, start.card)
        if (target) void moveCard(start.card.id, target).catch(() => undefined)
      }
    }
    dragStart.current = null
    setDraggedCardId(null)
    setDropColumn(null)
  }

  function confirmDeletion() {
    if (!deletion) return
    onChange((data) => {
      if (deletion.kind === 'card') return { ...data, tutorialCards: data.tutorialCards.filter((card) => card.id !== deletion.id) }
      if (data.knowledgeTypes.length <= 1) return data
      return {
        knowledgeTypes: data.knowledgeTypes.filter((type) => type.id !== deletion.id),
        tutorialCards: data.tutorialCards.filter((card) => card.typeId !== deletion.id),
      }
    }).then(() => setDeletion(null), () => undefined)
  }

  function renderCard(card: TutorialCard, floatingIndex?: number) {
    const account = card.resourceType === '账号'
    const passwordVisible = visiblePasswordId === card.id
    const isFloating = floatingIndex !== undefined && view === 'canvas'
    return <OperationsCanvasCard key={card.id} label={card.title} id={isFloating ? floatingKey(card.id) : resourceKey(card.id)}
      floatingAt={isFloating ? { x: 100 + floatingIndex * 280, y: 90 + knowledgeTypes.length * 205 } : undefined}>
      <ClickableCard padding={3} label={card.title} data-operation-record={resourceKey(card.id)} className="knowledge-kanban__card" data-dragged={draggedCardId === card.id || undefined}
        onClick={() => { if (view === 'canvas' || !draggedClick.current) openCard(card) }}
        onKeyDown={() => { draggedClick.current = false }}
        onPointerDown={view === 'list' ? (event) => startDrag(event, card) : undefined}
        onPointerMove={view === 'list' ? updateDrag : undefined}
        onPointerUp={view === 'list' ? finishDrag : undefined}
        onPointerCancel={view === 'list' ? finishDrag : undefined}
        onLostPointerCapture={view === 'list' ? finishDrag : undefined}>
        <VStack gap={2}>
          <HStack hAlign="between" vAlign="start">
            <Badge label={account ? '账号' : '教程'} variant={account ? 'teal' : 'neutral'} />
            <div className="knowledge-kanban__card-actions" onClick={(event) => event.stopPropagation()}>
              <IconButton label={`编辑资料 ${card.title}`} variant="ghost" size="sm" icon={<WorkspaceIcon name="edit" size={14} />} onClick={() => openCard(card)} />
              <IconButton label={`删除资料 ${card.title}`} variant="ghost" size="sm" className="knowledge-kanban__delete-action" icon={<WorkspaceIcon name="trash" size={14} />} onClick={() => setDeletion({ kind: 'card', id: card.id, name: card.title })} />
            </div>
          </HStack>
          <VStack gap={1}>
            <Heading level={4} accessibilityLevel={3}>{card.title}</Heading>
            {card.description && <Text type="supporting" color="secondary" maxLines={2}>{card.description}</Text>}
          </VStack>
          {account && (card.account || card.password) && <VStack gap={1}>
            {card.account && <Text type="supporting" color="secondary">账号：{card.account}</Text>}
            {card.password && <div className="knowledge-kanban__password">
              <Text type="supporting" color="secondary">密码：{passwordVisible ? card.password : '••••••••'}</Text>
              <Button size="sm" variant="ghost" label={passwordVisible ? '隐藏密码' : '查看密码'} onClick={() => setVisiblePasswordId(passwordVisible ? null : card.id)} />
            </div>}
          </VStack>}
          {card.url
            ? <HStack gap={1} vAlign="center">
              <Link href={card.url} isExternalLink newTabLabel="（在新标签页打开）" type="supporting">打开资料</Link>
              <IconButton
                label={`复制资料链接 ${card.title}`}
                tooltip="复制链接"
                icon={<Icon icon="copy" />}
                size="sm"
                variant="ghost"
                onClick={(event) => {
                  event.stopPropagation()
                  void copyLink(card.url)
                }}
              />
            </HStack>
            : <Text type="supporting" color="secondary">未添加资料链接</Text>}
        </VStack>
      </ClickableCard>
      {links.linkButton(card.id, card.title)}
    </OperationsCanvasCard>
  }

  return <>
    <div ref={board} className="knowledge-kanban" data-view={view} onPointerMove={links.updatePointer}>
      <Layout
        height="fill"
        header={view === 'list' ? <LayoutHeader hasDivider padding={4}>
          <Toolbar label="资料库操作" gap={2}
            startContent={<><Heading level={3} accessibilityLevel={1}>资料库</Heading><Badge label={visibleCount} variant="neutral" /></>}
            endContent={<HStack gap={2} wrap="wrap">
              <Button label="新增类型" variant="secondary" onClick={() => addType()} />
            </HStack>}
          />
        </LayoutHeader> : undefined}
        content={<LayoutContent padding={view === 'canvas' || knowledgeTypes.length ? 0 : 4}>
          {!knowledgeTypes.length && !floatingCards.length ? <EmptyState
            icon={<Icon icon="viewColumns" size="lg" color="secondary" />}
            title="暂无资料" description={view === 'canvas' ? '点击画布空白处新增类型或卡片。' : '先新增类型，再添加资料。'}
          /> : <div className="knowledge-kanban__lanes" aria-label={view === 'canvas' ? '资料库画布' : '资料分类看板'}>
            {knowledgeTypes.map((type, index) => {
              const cards = cardsByType.get(type.id) ?? []
              const isDropTarget = dropColumn === type.id
              const heading = (
                <div className="knowledge-kanban__lane-heading" data-operation-record={`type:${type.id}`}>
                  <span aria-hidden="true"><StatusDot variant={columnColor(type.color, index)} label="类型颜色" /></span>
                  <Heading level={4} accessibilityLevel={2}>{type.title}</Heading>
                  <Text type="supporting" color="secondary" hasTabularNumbers>{cards.length}</Text>
                  <div className="knowledge-kanban__lane-actions" onClick={(event) => event.stopPropagation()}>
                    <IconButton size="sm" variant="ghost" className="knowledge-kanban__add-action" label={`在${type.title}中新增资料`} icon={<WorkspaceIcon name="plus" size={15} />} onClick={() => addCard(type.id)} />
                    <div className="knowledge-kanban__lane-actions-secondary">
                      <IconButton label={`编辑类型 ${type.title}`} variant="ghost" size="sm" icon={<WorkspaceIcon name="edit" size={14} />} onClick={() => {
                        draftPoint.current = null
                        setTypeDraft({ ...type, color: columnColor(type.color, index) })
                      }} />
                      <IconButton label={`删除类型 ${type.title}`} variant="ghost" size="sm" className="knowledge-kanban__delete-action" isDisabled={knowledgeTypes.length <= 1} icon={<WorkspaceIcon name="trash" size={14} />} onClick={() => setDeletion({ kind: 'type', id: type.id, name: type.title })} />
                    </div>
                  </div>
                </div>
              )
              const content = <>
                {cards.length === 0 && <div className="knowledge-kanban__empty">
                  <EmptyState isCompact icon={<Icon icon="viewColumns" size="lg" color="secondary" />} title={query ? '暂无匹配资料' : '暂无资料'} />
                </div>}
                {cards.map((card) => renderCard(card))}
              </>
              return <section key={type.id} className="knowledge-kanban__lane" aria-label={type.title} data-type-id={type.id} data-type-color={columnColor(type.color, index)} data-drop-target={isDropTarget || undefined}>
                {view === 'canvas' ? <OperationsCanvasGroup heading={heading} headingLabel={type.title}
                  movementId={typeKey(type.id)} {...links.targetProps(type.id)}
                  onDisconnect={(key) => connectCard(key.slice('resource:'.length), '')}>
                  {cards.map((card) => renderCard(card))}
                </OperationsCanvasGroup> :
                  <Card variant="muted" padding={0} className="knowledge-kanban__lane-surface">
                    <Layout height="fill"
                      header={<LayoutHeader hasDivider padding={3}>{heading}</LayoutHeader>}
                      content={<LayoutContent padding={2}>
                        <div className="knowledge-kanban__stack">{content}</div>
                      </LayoutContent>}
                    />
                  </Card>}
              </section>
            })}
            {view === 'canvas' ? floatingCards.map((card, index) => renderCard(card, index)) : floatingCards.length > 0 && (
              <section className="knowledge-kanban__lane" aria-label="未连接">
                <Card variant="muted" padding={0} className="knowledge-kanban__lane-surface">
                  <Layout height="fill" header={<LayoutHeader hasDivider padding={3}><Heading level={4}>未连接</Heading></LayoutHeader>}
                    content={<LayoutContent padding={2}><div className="knowledge-kanban__stack">{floatingCards.map((card) => renderCard(card))}</div></LayoutContent>} />
                </Card>
              </section>
            )}
          </div>}
        </LayoutContent>}
      />
      {links.preview}
    </div>

    {cardDraft && <WorkspaceDialog title={tutorialCards.some((card) => card.id === cardDraft.id) ? '编辑资料' : '新增资料'} onClose={() => setCardDraft(null)}>
      <form className="knowledge-kanban__form" onSubmit={saveCard}>
        <VStack gap={3}>
          <TextInput label="资料名称" isRequired value={cardDraft.title} onChange={(title) => setCardDraft({ ...cardDraft, title })} />
          <Selector label="所属分类" value={assignedTypes.has(cardDraft.typeId) ? cardDraft.typeId : detachedType}
            options={[{ value: detachedType, label: '未连接' }, ...knowledgeTypes.map(({ id, title }) => ({ value: id, label: title }))]}
            onChange={(typeId) => setCardDraft({ ...cardDraft, typeId: typeId === detachedType ? '' : typeId })} />
          <Selector label="资料类型" value={cardDraft.resourceType ?? '教程'} options={['教程', '账号']} onChange={(value) => {
            setShowDraftPassword(false)
            setCardDraft({ ...cardDraft, resourceType: value === '账号' ? '账号' : '教程' })
          }} />
          {cardDraft.resourceType === '账号' && <>
            <TextInput label="账号" isRequired value={cardDraft.account ?? ''} onChange={(account) => setCardDraft({ ...cardDraft, account })} />
            <HStack gap={2} vAlign="end">
              <TextInput label="密码" isRequired type={showDraftPassword ? 'text' : 'password'} autoComplete="off" width="100%" value={cardDraft.password ?? ''} onChange={(password) => setCardDraft({ ...cardDraft, password })} />
              <IconButton label={showDraftPassword ? '隐藏密码' : '显示密码'} icon={<WorkspaceIcon name="eye" size={16} />} onClick={() => setShowDraftPassword((visible) => !visible)} />
            </HStack>
          </>}
          <TextInput label="链接" type="url" value={cardDraft.url} onChange={(url) => setCardDraft({ ...cardDraft, url })} placeholder="https://" />
        </VStack>
        <WorkspaceDialogActions>
          <Button label="取消" variant="secondary" onClick={() => setCardDraft(null)} />
          <Button label="保存资料" variant="primary" type="submit" isDisabled={!cardDraft.title.trim() || (cardDraft.resourceType === '账号' && (!cardDraft.account?.trim() || !cardDraft.password))} />
        </WorkspaceDialogActions>
      </form>
    </WorkspaceDialog>}

    {typeDraft && <WorkspaceDialog title={knowledgeTypes.some((type) => type.id === typeDraft.id) ? '编辑资料类型' : '新增资料类型'} onClose={closeType}>
      <form className="knowledge-kanban__form" onSubmit={saveType}>
        <VStack gap={3}>
          <TextInput label="类型名称" isRequired value={typeDraft.title} onChange={(title) => setTypeDraft({ ...typeDraft, title })} />
          <Selector label="类型颜色" value={typeDraft.color} options={columnColors.map(({ value, label }) => ({ value, label, icon: <span aria-hidden="true"><StatusDot variant={value} label={label} /></span> }))}
            onChange={(color) => setTypeDraft({ ...typeDraft, color })} />
          <TextArea label="类型说明" value={typeDraft.description} onChange={(description) => setTypeDraft({ ...typeDraft, description })} />
        </VStack>
        <WorkspaceDialogActions>
          <Button label="取消" variant="secondary" onClick={closeType} />
          <Button label="保存类型" variant="primary" type="submit" isDisabled={!typeDraft.title.trim()} />
        </WorkspaceDialogActions>
      </form>
    </WorkspaceDialog>}

    {deletion && <WorkspaceDialog title={deletion.kind === 'type' ? '删除资料类型？' : '删除资料？'} onClose={() => setDeletion(null)}>
      <div className="knowledge-kanban__form">
        <Text type="body">{deletion.kind === 'type' ? `删除「${deletion.name}」后，该类型下的资料也会被删除。` : `删除「${deletion.name}」后无法恢复。`}</Text>
        <WorkspaceDialogActions>
          <Button label="取消" variant="secondary" onClick={() => setDeletion(null)} />
          <Button label="确认删除" variant="destructive" onClick={confirmDeletion} />
        </WorkspaceDialogActions>
      </div>
    </WorkspaceDialog>}
  </>
}
