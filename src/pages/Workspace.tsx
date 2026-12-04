import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { HStack, VStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import type { TreeListItemData } from '@astryxdesign/core/TreeList'
import { Theme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'
import TopBar from '../components/TopBar'
import ReqPool, { compareRequirements } from '../components/ReqPool'
import CompAnalysis from '../components/CompAnalysis'
import RequirementDetailPage from '../components/RequirementDetailPage'
import ProjectManagerBoard, { normalizeProjectStore } from '../components/ProjectManagerBoard'
import OperationsWorkspace, { campaignStatuses, normalizeOperationsState, type OperationsState } from '../components/OperationsWorkspace'
import OperationsCanvas, { type OperationsView } from '../components/OperationsCanvas'
import OperationsDock from '../components/OperationsDock'
import { groupKnowledgeCards } from '../components/OperationsKnowledgeBoard'
import SummaryWorkspace from '../components/SummaryWorkspace'
import TodoWorkspace, { TodoDetailDialog } from '../components/TodoWorkspace'
import { WorkspaceOverlay } from '../components/WorkspaceDialog'
import { WORKSPACE_TABS, MENUS, REQ_STATUSES, type Space, type Requirement, type RequirementStatus, type Competitor, type WorkspaceTabKey, type ProjectStore } from '../lib/store'
import { fetchRequirements, insertRequirement, updateRequirement, updateRequirementStatus, updateRequirementAttachments, fetchCompetitors, insertCompetitor, updateCompetitor, deleteCompetitorRow, deleteRequirementRow } from '../lib/api'
import { deleteLocalFilesForEntity, listLocalFiles } from '../lib/localFiles'
import { groupTodos, normalizeTodos, useTodoReminders, workspaceTodoActions } from '../lib/todos'
import { useWorkspaceSync } from '../lib/workspaceSync'
import { workspaceRecordCommands } from '../lib/workspaceRecordCommands'
import './operations-canvas.css'

const TODO_TAB = { key: 'todos', label: '待办事项', icon: 'check' }
const productListTabs = [...MENUS['产品经理'], TODO_TAB]
const CommandDialog = lazy(() => import('../components/TodoCommandDialog'))

interface Props {
  space: Space
  workspaceKey: string
  onBackToHome: () => void
}

export default function Workspace({ space, workspaceKey, onBackToHome }: Props) {
  const isProductManager = space.types.includes('产品经理')
  const isOperationsManager = !isProductManager && space.types.includes('独立站电商运营')
  const hasCanvas = isProductManager || isOperationsManager
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<WorkspaceTabKey>('workbench')
  const [showTodos, setShowTodos] = useState(false)
  const [todoDetailId, setTodoDetailId] = useState<string | null>(null)
  const [commandRequest, setCommandRequest] = useState<{ scope: string; id: string | null }>()
  const [taskCommandContext, setTaskCommandContext] = useState<{ projectId: string | null; taskId: string | null }>()
  const onTaskCommandContext = useCallback((projectId: string | null, taskId: string | null) => {
    setTaskCommandContext({ projectId, taskId })
  }, [])
  const [searchQuery, setSearchQuery] = useState('')
  const [reminderCount, setReminderCount] = useState(0)
  const [reminderItems, setReminderItems] = useState<{ id: string; kind: 'task' | 'issue' | 'requirement'; title: string; dueDate: string; taskId?: string; reqId?: string; projectId?: string }[]>([])
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [productWriteError, setProductWriteError] = useState('')
  const [productLoadError, setProductLoadError] = useState('')
  const [productLoading, setProductLoading] = useState(isProductManager)
  const [productLoadAttempt, setProductLoadAttempt] = useState(0)
  const [activeMenu, setActiveMenu] = useState(isOperationsManager ? 'ops-knowledge' : isProductManager ? 'req' : 'proj')
  const [operationsView, setOperationsView] = useState<OperationsView>('canvas')
  const [operationsFocus, setOperationsFocus] = useState<{ id: string; itemId: string } | null>(null)
  const [operationsCreate, setOperationsCreate] = useState<string | null>(null)
  const [detailTarget, setDetailTarget] = useState<string | null>(null)
  const [requirements, setRequirements] = useState<Requirement[]>([])
  const [competitors, setCompetitors] = useState<Competitor[]>([])
  const sync = useWorkspaceSync(space.id)
  const operationsRow = sync.rows?.operations
  const projectRow = sync.rows?.projects
  const todoRow = sync.rows?.todos
  const operations = useMemo(() => normalizeOperationsState(operationsRow?.data), [operationsRow])
  const projects = useMemo(() => normalizeProjectStore(projectRow?.data), [projectRow])
  const allTodos = useMemo(() => normalizeTodos(todoRow?.data), [todoRow])
  const todos = useMemo(() => allTodos.filter((todo) => todo.deletedAt === undefined), [allTodos])
  const todoActions = workspaceTodoActions((change) =>
    sync.update('todos', todoRow?.revision, normalizeTodos, change)
  )
  const { saveTodo, deleteTodo, completeTodo } = todoActions

  function patchOperations(change: (state: OperationsState) => OperationsState) {
    return sync.update('operations', operationsRow?.revision, normalizeOperationsState, change)
  }

  function patchProjects(change: (state: ProjectStore) => ProjectStore) {
    return sync.update('projects', projectRow?.revision, normalizeProjectStore, change)
  }
  const todoReminders = useTodoReminders(todos)
  const todoDetail = todos.find((item) => item.id === todoDetailId)

  useEffect(() => {
    if (!isProductManager) return
    let cancelled = false
    setProductLoading(true)
    setProductLoadError('')
    void (async () => {
      const [fetchedRequirements, cs] = await Promise.all([fetchRequirements(space.id), fetchCompetitors(space.id)])
      const requirementsWithLocalFiles = await Promise.all(fetchedRequirements.map(async (requirement) => ({
        ...requirement,
        attachments: await listLocalFiles('requirement', requirement.id) as Requirement['attachments'],
      })))
      const competitorsWithLocalFiles = await Promise.all(cs.map(async (competitor) => ({
        ...competitor,
        image: (await listLocalFiles('competitor', competitor.id))[0] as Competitor['image'],
      })))
      if (cancelled) return
      setRequirements(requirementsWithLocalFiles)
      setCompetitors(competitorsWithLocalFiles)
      setProductLoadError('')
    })().catch(() => { if (!cancelled) setProductLoadError('无法读取需求和竞品，请重试') })
      .finally(() => { if (!cancelled) setProductLoading(false) })
    return () => { cancelled = true }
  }, [space.id, isProductManager, productLoadAttempt])

  useEffect(() => {
    if (!isProductManager) return
    const now = Date.now()
    const requirementsWithinDay = requirements
      .filter((item) => item.launchDate)
      .map((item) => ({ item, time: new Date(item.launchDate as string).getTime() }))
      .filter(({ time }) => time > now && time - now < 24 * 60 * 60 * 1000)
      .map(({ item }) => ({ id: `requirement-${item.id}`, kind: 'requirement' as const, title: item.name, dueDate: (item.launchDate as string).slice(0, 10), reqId: item.id }))
    setReminderItems(requirementsWithinDay)
  }, [isProductManager, requirements])

  function updateReqStatus(reqId: string, status: RequirementStatus) {
    void updateRequirementStatus(reqId, status).then(() => {
      setRequirements((prev) => prev.map((item) => item.id === reqId ? { ...item, status } : item))
      setProductWriteError('')
    }).catch(() => setProductWriteError('无法同步需求状态，请重试'))
  }

  async function addRequirement(item: Requirement, requireLaunchDate = false) {
    await insertRequirement(item, requireLaunchDate)
    setRequirements((prev) => [...prev, item])
    revealNewCard(`requirement:${item.id}`)
  }

  async function addCompetitor(item: Competitor) {
    await insertCompetitor(item)
    setCompetitors((prev) => [...prev, item])
    revealNewCard(`competitor:${item.id}`)
  }

  function revealNewCard(id: string) {
    if (operationsView === 'canvas') setOperationsFocus({ id, itemId: id })
  }

  async function updateCompetitorFields(id: string, patch: Partial<Competitor>, expected?: Competitor) {
    await updateCompetitor(id, { name: patch.name, url: patch.url, description: patch.description, createdAt: patch.createdAt }, expected)
    setCompetitors((prev) => prev.map((item) => item.id === id ? { ...item, ...patch } : item))
  }

  async function deleteCompetitor(id: string) {
    await deleteLocalFilesForEntity('competitor', id, space.id)
    await deleteCompetitorRow(id)
    setCompetitors((prev) => prev.filter((item) => item.id !== id))
  }

  async function deleteRequirement(reqId: string) {
    await deleteLocalFilesForEntity('requirement', reqId, space.id)
    await deleteRequirementRow(reqId)
    setRequirements((prev) => prev.filter((item) => item.id !== reqId))
    setDetailTarget((current) => current === reqId ? null : current)
  }

  function updateRequirementFiles(reqId: string, attachments: Requirement['attachments']) {
    setRequirements((prev) => prev.map((item) => item.id === reqId ? { ...item, attachments } : item))
    void updateRequirementAttachments(reqId, attachments)
  }

  async function updateRequirementFields(reqId: string, patch: Partial<Requirement>, expected?: Requirement) {
    await updateRequirement(reqId, patch, expected)
    setRequirements((prev) => prev.map((item) => item.id === reqId ? { ...item, ...patch } : item))
  }

  const clearCreateRequest = useCallback(() => setOperationsCreate(null), [])
  const requirementDetail = detailTarget ? requirements.find((item) => item.id === detailTarget) : undefined

  function renderProductContent() {
    if (productLoading) return <Text role="status">正在读取需求和竞品…</Text>
    if (productLoadError) return <HStack gap={2} wrap="wrap">
      <Banner status="error" title={productLoadError} />
      <Button label="重试" variant="secondary" onClick={() => setProductLoadAttempt((value) => value + 1)} />
    </HStack>
    if (activeMenu === 'comp') return <CompAnalysis spaceId={space.id} competitors={competitors} onAdd={addCompetitor}
      onUpdate={updateCompetitorFields} onDelete={deleteCompetitor} view={operationsView} searchQuery={searchQuery}
      createRequested={operationsCreate === 'comp'} onCreateHandled={clearCreateRequest} />
    return <ReqPool spaceId={space.id} requirements={requirements} competitors={competitors} activeReqId={detailTarget}
      onAdd={addRequirement} onOpenTrack={setDetailTarget} onDelete={deleteRequirement} view={operationsView} searchQuery={searchQuery}
      createRequested={operationsCreate === 'req'} onCreateHandled={clearCreateRequest} />
  }

  const view = activeWorkspaceTab === 'workbench' ? 'board' : activeWorkspaceTab
  const activeTopTab = showTodos ? TODO_TAB.key : hasCanvas ? activeMenu : activeWorkspaceTab
  const productListView = isProductManager && operationsView === 'list'
  const knowledgeView = isOperationsManager && activeTopTab === 'ops-knowledge'
  const commandScope = activeTopTab === 'workbench' ? `${activeTopTab}:${taskCommandContext?.projectId ?? ''}` : activeTopTab
  const commandTarget = commandRequest?.scope === commandScope ? commandRequest.id : undefined
  const recordCommands = workspaceRecordCommands(activeTopTab, {
    spaceId: space.id, requirements, competitors, projects, operations, campaignStatuses,
    selectedProject: projects.projects.find((project) => project.id === taskCommandContext?.projectId && !project.archivedAt),
    selectedTask: taskCommandContext?.taskId,
    selectedRequirement: commandTarget,
    saveRequirement: updateRequirementFields, saveCompetitor: updateCompetitorFields, patchProjects, patchOperations,
    addRequirement: (item) => addRequirement(item, true), addCompetitor, deleteRequirement, deleteCompetitor,
    open: (record) => {
      if (activeTopTab === 'req') { setDetailTarget(record.id); return }
      if (activeTopTab === 'workbench') { setOpenTaskId(record.id); return }
      const prefixes: Record<string, string> = { comp: 'competitor', 'ops-knowledge': 'resource', 'ops-products': 'product', 'ops-ads': 'campaign' }
      const prefix = prefixes[activeTopTab]
      if (prefix && operationsView === 'canvas') {
        const id = `${prefix}:${record.id}`
        setSearchQuery('')
        setOperationsFocus({ id, itemId: id })
      } else setSearchQuery(record.title)
    },
  })

  function changeWorkspaceTab(key: string) {
    setOperationsFocus(null)
    setShowTodos(key === TODO_TAB.key)
    setSearchQuery('')
    setCommandRequest(undefined)
    if (key === TODO_TAB.key) return
    if (hasCanvas) {
      setActiveMenu(key)
      setDetailTarget(null)
      return
    }
    setActiveWorkspaceTab(key as WorkspaceTabKey)
    setDetailTarget(null)
    setOpenTaskId(null)
  }

  function openOperationsCreate(key: string) {
    if (key !== activeTopTab) changeWorkspaceTab(key)
    setOperationsCreate(key)
  }

  function operationsTree(): TreeListItemData[] {
    function leaf(id: string, label: string, target = id): TreeListItemData {
      return { id, label, isSelected: operationsFocus?.itemId === id, onClick: () => {
        setSearchQuery('')
        setOperationsFocus({ id: target, itemId: id })
      } }
    }
    function branch(id: string, label: string, children: TreeListItemData[], target = id): TreeListItemData {
      return { ...leaf(id, label, target), children, isExpanded: true }
    }

    if (activeTopTab === 'ops-knowledge') {
      const types = operations.knowledgeTypes ?? []
      const groups = groupKnowledgeCards(types, operations.tutorialCards)
      const entries = types.map(({ id, title }) => branch(`type:${id}`, title,
        (groups.get(id) ?? []).map((card) => leaf(`resource:${card.id}`, card.title))
      ))
      const loose = groups.get('')
      if (loose?.length) entries.push(branch('unlinked', '未连接', loose.map((card) => leaf(`resource:${card.id}`, card.title)), `resource:${loose[0].id}`))
      return entries
    }
    if (activeTopTab === 'ops-ads') {
      const statuses = new Set([...campaignStatuses, ...operations.campaigns.map((item) => item.status)])
      return [...statuses].map((status) => {
        const plans = operations.campaigns.filter((item) => item.status === status)
        const items = plans.map((item) => leaf(`campaign:${item.id}`, item.name))
        return branch(`campaign-status:${status}`, status, items, items[0]?.id ?? 'campaign-overview')
      })
    }
    if (activeTopTab === TODO_TAB.key) return groupTodos(todos, Date.now()).map(({ id, title, items }) =>
      branch(`todo-status:${id}`, title, items.map((item) => leaf(`todo:${item.id}`, item.title))))
    if (activeTopTab === 'req') {
      const sorted = requirements.slice().sort(compareRequirements)
      return REQ_STATUSES.map((status) => branch(`requirement-status:${status}`, status,
        sorted.filter((item) => item.status === status).map((item) => leaf(`requirement:${item.id}`, item.name))))
    }
    if (activeTopTab === 'comp') return competitors.slice().sort((a, b) => b.createdAt - a.createdAt)
      .map((item) => leaf(`competitor:${item.id}`, item.name))
    return operations.products.length ? [branch('products', '全部选品',
      operations.products.map((item) => leaf(`product:${item.id}`, item.name)),
      operationsView === 'canvas' ? `product:${operations.products[0].id}` : 'products')] : []
  }

  const todoWorkspace = <TodoWorkspace todos={todos} searchQuery={searchQuery} error={sync.writeError}
    onOpenDetails={setTodoDetailId} onSave={saveTodo} onDelete={deleteTodo} onComplete={completeTodo}
    operationsView={hasCanvas ? operationsView : undefined}
    showCreateButton={!hasCanvas || productListView}
    createRequested={operationsCreate === TODO_TAB.key} onCreateHandled={clearCreateRequest} />

  const frame = <div className={`workspace-frame${hasCanvas ? ' workspace-frame--ops' : ''}`} data-todo-canvas={showTodos && hasCanvas && operationsView === 'canvas' && Boolean(sync.rows) || undefined}>
    <TopBar
      title={space.name}
      workspaceTabs={productListView ? productListTabs : hasCanvas ? undefined : [...WORKSPACE_TABS, TODO_TAB]}
      activeWorkspaceTab={activeTopTab}
      onWorkspaceTabChange={changeWorkspaceTab}
      operationsView={hasCanvas ? operationsView : undefined}
      onOperationsViewChange={setOperationsView}
      onBackToHome={onBackToHome}
      hideTitle
      searchQuery={searchQuery}
      searchLabel={showTodos ? '搜索待办事项' : knowledgeView ? '搜索资料' : isOperationsManager ? '搜索运营记录' : isProductManager ? '搜索需求与竞品' : '搜索项目内容'}
      onSearchChange={setSearchQuery}
      reminderCount={isProductManager ? reminderItems.length : reminderCount}
      reminderItems={reminderItems}
      todoReminders={todoReminders}
      todoReminderError={sync.writeError || sync.loadError}
      onCompleteTodo={(id) => { void completeTodo(id) }}
      onOpenTodoDetails={setTodoDetailId}
      todoDetailsOpen={Boolean(todoDetail)}
      onReminderClick={(item) => {
        setCommandRequest(undefined)
        setShowTodos(false)
        if (item.kind === 'requirement' && item.reqId) {
          setOperationsFocus(null)
          setActiveMenu('req')
          setDetailTarget(item.reqId)
        } else if (item.taskId) {
          setActiveWorkspaceTab('workbench')
          setOpenTaskId(item.taskId)
        }
      }}
      onSummaryClick={!sync.rows || isProductManager || isOperationsManager ? undefined : () => setSummaryOpen(true)}
    />
    <div className={`main${hasCanvas ? ' main--ops' : ' main--project'}`}>
      {!sync.rows && <VStack gap={2} padding={4}>
        {sync.loadError ? <>
          <Banner status="error" title={sync.loadError} />
          <Button label="重试" variant="secondary" onClick={() => void sync.refresh()} />
        </> : <Text role="status">正在读取账号数据…</Text>}
      </VStack>}
      {sync.rows && hasCanvas && <>
        {productWriteError && <Banner status="error" title={productWriteError} />}
        {sync.writeError && !showTodos && <Banner status="error" title={sync.writeError} />}
        <div className="ops-workspace" data-product-list={productListView || undefined}>
          {!productListView && <OperationsDock active={activeTopTab} productManager={isProductManager} getTreeItems={operationsTree} onNavigate={(key) => {
            setOperationsCreate(null)
            if (key !== activeTopTab) changeWorkspaceTab(key)
          }} onCreate={openOperationsCreate} />}
          <OperationsCanvas workspaceKey={workspaceKey} module={activeTopTab} view={operationsView} focusRequest={operationsFocus} onCreate={openOperationsCreate}>
            {showTodos ? todoWorkspace : isProductManager ? renderProductContent() : <OperationsWorkspace state={operations} updateState={patchOperations}
              spaceId={space.id} activeMenu={activeMenu} searchQuery={searchQuery} view={operationsView}
              createRequested={operationsCreate === activeMenu} onCreateHandled={clearCreateRequest} />}
          </OperationsCanvas>
        </div>
      </>}
      {sync.rows && !hasCanvas && <>
        {sync.writeError && !showTodos && <Banner status="error" title={sync.writeError} />}
        <section className="content content--project workspace-module" hidden={showTodos}>
            <ProjectManagerBoard
              key={space.id}
              store={projects}
              patchStore={patchProjects}
              spaceId={space.id}
              searchQuery={searchQuery}
              onRemindersChange={setReminderCount}
              onReminders={setReminderItems}
              onOpenTask={view !== 'board' ? (taskId) => { setActiveWorkspaceTab('workbench'); setOpenTaskId(taskId) } : undefined}
              openTaskId={view === 'board' ? openTaskId : undefined}
              onCloseTask={() => setOpenTaskId(null)}
              onCommandContext={onTaskCommandContext}
              view={view}
            />
        </section>
        {showTodos && <section className="content content--project content--todos">
          {todoWorkspace}
        </section>}
      </>}
    </div>
    {requirementDetail && <WorkspaceOverlay label={`需求详情：${requirementDetail.name}`} onClose={() => setDetailTarget(null)}>
      <div className="requirement-detail-modal-shell">
        <RequirementDetailPage requirement={requirementDetail} requirements={requirements} competitors={competitors}
          onStatusChange={updateReqStatus} onUpdateAttachments={updateRequirementFiles} onUpdateRequirement={updateRequirementFields} onClose={() => setDetailTarget(null)}
          onCommand={() => { setDetailTarget(null); setCommandRequest({ scope: 'req', id: requirementDetail.id }) }} />
      </div>
    </WorkspaceOverlay>}
    {todoDetail && <TodoDetailDialog todo={todoDetail} onClose={() => setTodoDetailId(null)} onCommand={showTodos ? () => {
      setTodoDetailId(null)
      setCommandRequest({ scope: TODO_TAB.key, id: todoDetail.id })
    } : undefined} />}
    {sync.rows && (showTodos || recordCommands && (!isProductManager || !productLoading && !productLoadError)) && <Suspense fallback={null}>
      <CommandDialog key={commandScope} workspaceKey={workspaceKey} todos={allTodos} visible target={commandTarget} module={recordCommands}
        onOpen={() => setCommandRequest({ scope: commandScope, id: null })} onClose={() => setCommandRequest(undefined)} onOpenDetails={setTodoDetailId} actions={todoActions} />
    </Suspense>}
    {summaryOpen && <SummaryWorkspace projects={projects.projects} tasks={projects.tasks} issues={projects.issues} summaries={projects.summaries} onChange={(summaries) => patchProjects((current) => ({ ...current, summaries }))} onClose={() => setSummaryOpen(false)} />}
  </div>
  return hasCanvas ? <Theme theme={neutralTheme} mode="dark">{frame}</Theme> : frame
}
