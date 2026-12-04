import type { OperationsState } from '../components/OperationsWorkspace'
import { deleteLocalFilesForEntity } from './localFiles'
import { appendPlainTextToRichText, richTextPlainText } from './richText'
import { commandAmount, commandDate, commandOption, commandTime, dateValue, type CommandRecord, type RecordCommandScope, type RecordEdit } from './recordCommands'
import { PRIORITIES, REQ_STATUSES, TASK_STATUSES, uid, type Competitor, type ProjectStore, type Requirement } from './store'

interface Sources {
  spaceId: string
  requirements: Requirement[]
  competitors: Competitor[]
  projects: ProjectStore
  operations: OperationsState
  selectedProject?: ProjectStore['projects'][number]
  selectedTask?: string | null
  selectedRequirement?: string | null
  campaignStatuses: readonly OperationsState['campaigns'][number]['status'][]
  saveRequirement: (id: string, patch: Partial<Requirement>, expected: Requirement) => Promise<void>
  saveCompetitor: (id: string, patch: Partial<Competitor>, expected: Competitor) => Promise<void>
  addRequirement: (item: Requirement) => Promise<void>
  addCompetitor: (item: Competitor) => Promise<void>
  deleteRequirement: (id: string) => Promise<void>
  deleteCompetitor: (id: string) => Promise<void>
  patchProjects: (change: (value: ProjectStore) => ProjectStore) => Promise<void>
  patchOperations: (change: (value: OperationsState) => OperationsState) => Promise<void>
  open: (record: CommandRecord) => void
}

type Named = { id: string; name: string }
type Titled = { id: string; title: string }
type ScopeDetails = Omit<RecordCommandScope, 'create' | 'remove'>

function scope<T extends { id: string }>(
  noun: string, items: T[], describe: (item: T) => CommandRecord,
  save: (item: T, edit: RecordEdit) => Promise<void>, open: Sources['open'],
  options: Pick<RecordCommandScope, 'aliases' | 'context' | 'currentId' | 'canFilterPending' | 'calendarField'> = {},
): ScopeDetails {
  return {
    label: `${noun}指令`, noun, ...options, records: items.map(describe), open,
    async apply(id, edit) {
      const item = items.find((item) => item.id === id)
      if (!item) throw new Error('这条记录已变更，请重新查询。')
      if (!edit.text.trim()) throw new Error('请在指令中写明要保存的内容。')
      const field = ['标题', '名称'].includes(edit.field) ? '名称'
        : ['正文', '备注', '描述'].includes(edit.field) ? '内容' : edit.field
      await save(item, { ...edit, field })
    },
  }
}

function named(row: Named, detail?: string, searchable?: CommandRecord['searchable'], time?: number | string, pending?: boolean): CommandRecord {
  return { id: row.id, title: row.name, detail, searchable, time, pending }
}

function titled(row: Titled, detail?: string, searchable?: CommandRecord['searchable'], time?: number | string, pending?: boolean): CommandRecord {
  return { id: row.id, title: row.title, detail, searchable, time, pending }
}

function patchRow<T extends { id: string }>(items: T[], id: string, patch: Partial<T>) {
  if (!items.some((item) => item.id === id)) throw new Error('这条记录已变更，请重新查询。')
  return items.map((item) => item.id === id ? { ...item, ...patch } : item)
}

function unsupported(fields: string): never {
  throw new Error(`当前模块可修改${fields}。`)
}

function richValue(edit: RecordEdit) {
  return appendPlainTextToRichText('', edit.text)
}

function dateAfter(startDate: string | undefined, value: string) {
  const date = commandDate(value)
  if (startDate && date < startDate) throw new Error('截止日期不能早于开始日期。')
  return date
}

function workspaceCommandDetails(key: string, source: Sources): ScopeDetails | undefined {
  const { requirements, competitors, projects, operations, patchProjects, patchOperations, open } = source
  switch (key) {
    case 'req': return scope('需求', requirements, (row) => named(row, `${row.status} · ${row.priority}`, () => richTextPlainText(row.content), row.launchDate ?? row.createdAt, row.status !== '已上线'), async (row, edit) => {
      let patch: Partial<Requirement>
      switch (edit.field) {
        case '名称': patch = { name: edit.text }; break
        case '状态': patch = { status: commandOption(edit.text, REQ_STATUSES) }; break
        case '优先级': patch = { priority: commandOption(edit.text.toUpperCase(), PRIORITIES) }; break
        case '时间': case '日期': case '截止时间': case '上线日期': patch = { launchDate: commandDate(edit.text) }; break
        case '内容': patch = { content: richValue(edit) }; break
        default: unsupported('名称、状态、优先级、上线日期和正文')
      }
      await source.saveRequirement(row.id, patch, row)
    }, open, { calendarField: '上线日期', canFilterPending: true, aliases: ['需求卡', '需求池'], currentId: source.selectedRequirement ?? undefined })

    case 'comp': return scope('竞品', competitors, (row) => named(row, row.url, row.description, row.createdAt), async (row, edit) => {
      if (edit.field === '时间') return source.saveCompetitor(row.id, { createdAt: commandTime(edit.text).at }, row)
      if (edit.field === '名称') return source.saveCompetitor(row.id, { name: edit.text }, row)
      if (edit.field === '内容') return source.saveCompetitor(row.id, { description: edit.text }, row)
      if (edit.field === '网址') {
        if (!URL.canParse(edit.text) || !/^https?:\/\//iu.test(edit.text)) throw new Error('请输入以 http:// 或 https:// 开头的网址。')
        return source.saveCompetitor(row.id, { url: edit.text }, row)
      }
      return unsupported('名称、时间、网址和内容')
    }, open, { aliases: ['竞品分析'] })

    case 'workbench': {
      const project = source.selectedProject
      const tasks = project ? projects.tasks.filter((task) => task.projectId === project.id) : []
      return scope('任务', tasks, (row) => named(row, [row.status, row.priority, row.assignee && `负责人 ${row.assignee}`, row.endDate].filter(Boolean).join(' · '), () => richTextPlainText(row.content), row.endDate ?? row.createdAt, row.status !== '处理完成'),
        async (row, edit) => {
          let patch: Partial<typeof row>
          switch (edit.field) {
            case '名称': patch = { name: edit.text }; break
            case '负责人': patch = { assignee: edit.text }; break
            case '状态': patch = { status: edit.text === '完成' || edit.text === '已完成' ? '处理完成' : commandOption(edit.text, TASK_STATUSES) }; break
            case '优先级': patch = { priority: commandOption(edit.text.toUpperCase(), PRIORITIES) }; break
            case '时间': case '日期': case '截止时间': case '截止日期': patch = { endDate: dateAfter(row.startDate, edit.text) }; break
            case '内容': patch = { content: richValue(edit) }; break
            default: unsupported('名称、负责人、状态、优先级、截止时间和正文')
          }
          await patchProjects((current) => ({ ...current, tasks: patchRow(current.tasks, row.id, { ...patch, updatedAt: Date.now() }) }))
        }, open, { calendarField: '截止日期', canFilterPending: true, aliases: ['项目任务'], context: project?.name ?? '请先选择项目', currentId: source.selectedTask ?? undefined })
    }

    case 'knowledge': return scope('知识库', projects.knowledgeResources, (row) => named(row, row.fileName, undefined, row.createdAt), async (row, edit) => {
      const patch = edit.field === '名称' ? { name: edit.text }
        : edit.field === '时间' ? { createdAt: commandTime(edit.text).at } : unsupported('名称和时间')
      await patchProjects((current) => ({ ...current, knowledgeResources: patchRow(current.knowledgeResources, row.id, { ...patch, updatedAt: Date.now() }) }))
    }, open, { aliases: ['资料', '文件'] })

    case 'meeting': return scope('会议纪要', projects.meetings, (row) => titled(row, row.date, () => richTextPlainText(row.content), row.date), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { title: edit.text }
      else if (['日期', '会议日期', '时间'].includes(edit.field)) patch = { date: commandDate(edit.text) }
      else if (edit.field === '内容') patch = { content: richValue(edit) }
      else return unsupported('标题、会议日期和正文')
      await patchProjects((current) => ({ ...current, meetings: patchRow(current.meetings, row.id, { ...patch, updatedAt: Date.now() }) }))
    }, open, { calendarField: '会议日期', aliases: ['纪要', '会议'] })

    case 'retro': return scope('复盘', projects.retros, (row) => titled(row, projects.retroTypes.find((type) => type.id === row.typeId)?.name, () => richTextPlainText(row.content), row.createdAt), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { title: edit.text }
      else if (edit.field === '时间') patch = { createdAt: commandTime(edit.text).at }
      else if (edit.field === '内容') patch = { content: richValue(edit) }
      else return unsupported('标题、时间和正文')
      await patchProjects((current) => ({ ...current, retros: patchRow(current.retros, row.id, { ...patch, updatedAt: Date.now() }) }))
    }, open)

    case 'ops-knowledge': return scope('资料库', operations.tutorialCards, (row) => titled(row, row.status, [row.description, row.notes].join(' '), row.reviewDate || row.createdAt || row.updatedAt, row.status !== '已完成'), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { title: edit.text }
      else if (edit.field === '时间') patch = { reviewDate: commandDate(edit.text) }
      else if (edit.field === '状态') patch = { status: commandOption(edit.text === '完成' ? '已完成' : edit.text, ['未开始', '学习中', '已完成', '待复习']) }
      else if (edit.field === '内容') patch = { notes: edit.text }
      else return unsupported('标题、复习时间、状态和备注')
      await patchOperations((current) => ({ ...current, tutorialCards: patchRow(current.tutorialCards, row.id, { ...patch, updatedAt: Date.now() }) }))
    }, open, { calendarField: '复习日期', canFilterPending: true, aliases: ['资料', '教程'] })

    case 'ops-products': return scope('选品', operations.products, (row) => named(row, [row.conclusion, `售价 ${row.price} ${row.currency ?? 'CNY'}`].filter(Boolean).join(' · '), row.description, row.createdAt), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { name: edit.text }
      else if (edit.field === '时间') patch = { createdAt: commandTime(edit.text).at }
      else if (edit.field === '成本') patch = { cost: commandAmount(edit.text) }
      else if (edit.field === '售价') patch = { price: commandAmount(edit.text) }
      else if (edit.field === '内容') patch = { description: edit.text }
      else if (edit.field === '结论' || edit.field === '状态') patch = { conclusion: commandOption(edit.text, ['继续研究', '进入测试', '准备上架', '作为备选', '暂停']) }
      else return unsupported('名称、时间、成本、售价、结论和描述')
      await patchOperations((current) => ({ ...current, products: patchRow(current.products, row.id, patch) }))
    }, open, { aliases: ['商品', '选品库', '选品与成本'] })

    case 'ops-ads': return scope('投流', operations.campaigns, (row) => named(row, `${row.status} · 日预算 ${row.dailyBudget}`, row.notes, row.createdAt), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { name: edit.text }
      else if (edit.field === '时间') patch = { createdAt: commandTime(edit.text).at }
      else if (edit.field === '状态') patch = { status: commandOption(edit.text, source.campaignStatuses) }
      else if (edit.field === '日预算') patch = { dailyBudget: commandAmount(edit.text) }
      else if (edit.field === '内容') patch = { notes: edit.text }
      else return unsupported('名称、时间、投流记录状态、日预算和备注')
      await patchOperations((current) => ({ ...current, campaigns: patchRow(current.campaigns, row.id, patch) }))
    }, open, { aliases: ['投流计划', '投流记录', '投流库', '广告', '投流与数据'] })
  }
}

async function createRecord(key: string, title: string, at: number, source: Sources) {
  const { spaceId, patchProjects, patchOperations } = source
  const id = uid()
  const now = Date.now()
  const day = dateValue(at)
  switch (key) {
    case 'req':
      return source.addRequirement({ id, spaceId, name: title, version: 'V', content: '', priority: 'P1', status: '调研中', launchDate: day, createdAt: now })
    case 'comp':
      return source.addCompetitor({ id, spaceId, name: title, url: '', createdAt: at })
    case 'workbench': {
      const project = source.selectedProject
      if (!project) throw new Error('请先选择一个项目。')
      return patchProjects((current) => {
        if (!current.projects.some((item) => item.id === project.id && !item.archivedAt)) throw new Error('当前项目已变更，请重新选择。')
        const today = dateValue(now)
        const startDate = day < today ? day : today
        return { ...current, tasks: [...current.tasks, {
          id, projectId: project.id, name: title, content: '', detail: '', status: '调研中', priority: 'P1',
          startDate, endDate: day, progress: 0, createdAt: now,
        }] }
      })
    }
    case 'meeting':
      return patchProjects((current) => ({ ...current, meetings: [{ id, spaceId, title, date: day, content: '', taskIds: [], createdAt: now, updatedAt: now }, ...current.meetings] }))
    case 'knowledge':
      return patchProjects((current) => {
        const existing = current.knowledgeTypes.find((type) => type.name === '通用')
        const type = existing ?? { id: uid(), spaceId, name: '通用', createdAt: now }
        return { ...current, knowledgeTypes: existing ? current.knowledgeTypes : [...current.knowledgeTypes, type],
          knowledgeResources: [{ id, spaceId, typeId: type.id, name: title, fileName: title + '.txt', mimeType: 'text/plain', size: 0, createdAt: at, updatedAt: now }, ...current.knowledgeResources] }
      })
    case 'retro':
      return patchProjects((current) => {
        const existing = current.retroTypes.find((type) => type.name === '通用')
        const type = existing ?? { id: uid(), spaceId, name: '通用', createdAt: now }
        return { ...current, retroTypes: existing ? current.retroTypes : [...current.retroTypes, type],
          retros: [{ id, spaceId, typeId: type.id, title, content: '', createdAt: at, updatedAt: now }, ...current.retros] }
      })
    case 'ops-knowledge':
      return patchOperations((current) => ({ ...current, tutorialCards: [...current.tutorialCards, {
        id, typeId: current.knowledgeTypes?.[0]?.id ?? '', title, description: '', url: '', source: '', resourceType: '教程',
        goal: '', steps: '', outputs: '', status: '未开始', notes: '', attachments: [], nextAction: '', reviewDate: day, createdAt: now, updatedAt: now,
      }] }))
    case 'ops-products':
      return patchOperations((current) => ({ ...current, products: [...current.products, {
        id, name: title, description: '', image: '', images: [], supplier: '', currency: 'CNY', cost: 0, price: 0,
        shipping: 0, paymentFee: 0, adCost: 0, refundReserve: 0, evidence: '', competition: '', fulfillment: '', materials: '',
        conclusion: '继续研究', attachments: [], createdAt: at,
      }] }))
    case 'ops-ads':
      return patchOperations((current) => ({ ...current, campaigns: [...current.campaigns, {
        id, name: title, platform: 'Meta', productId: '', landingPage: '', dailyBudget: 0, totalBudget: 0,
        spend: 0, orders: 0, revenue: 0, status: '准备中', notes: '', createdAt: at,
      }] }))
  }
  throw new Error('当前模块无法新增记录。')
}

async function removeRecord(key: string, id: string, source: Sources) {
  const { spaceId, patchProjects, patchOperations } = source
  const remove = <T extends { id: string }>(items: T[]) => items.filter((item) => item.id !== id)
  function cleanFiles(type: string) {
    return deleteLocalFilesForEntity(type, id, spaceId).catch(() => {
      throw new Error('记录已删除，附件清理未完成。')
    })
  }
  switch (key) {
    case 'req': return source.deleteRequirement(id)
    case 'comp': return source.deleteCompetitor(id)
    case 'workbench':
      await patchProjects((current) => ({ ...current, tasks: remove(current.tasks), issues: current.issues.filter((issue) => issue.taskId !== id),
        meetings: current.meetings.map((meeting) => meeting.taskIds?.includes(id) ? { ...meeting, taskIds: meeting.taskIds.filter((taskId) => taskId !== id) } : meeting) }))
      return cleanFiles('task')
    case 'meeting':
      return patchProjects((current) => ({ ...current, meetings: remove(current.meetings) }))
    case 'knowledge':
      await patchProjects((current) => ({ ...current, knowledgeResources: remove(current.knowledgeResources) }))
      return cleanFiles('knowledge')
    case 'retro':
      await patchProjects((current) => ({ ...current, retros: remove(current.retros) }))
      return cleanFiles('retro')
    case 'ops-knowledge':
      return patchOperations((current) => ({ ...current, tutorialCards: remove(current.tutorialCards) }))
    case 'ops-products':
      await patchOperations((current) => ({ ...current, products: remove(current.products) }))
      return cleanFiles('product')
    case 'ops-ads':
      await patchOperations((current) => ({ ...current, campaigns: remove(current.campaigns) }))
      return cleanFiles('campaign')
  }
  throw new Error('当前模块无法删除记录。')
}

export function workspaceRecordCommands(key: string, source: Sources): RecordCommandScope | undefined {
  const details = workspaceCommandDetails(key, source)
  if (!details) return
  return { ...details,
    create: (title, at) => createRecord(key, title, at, source),
    remove: (id) => removeRecord(key, id, source),
  }
}
