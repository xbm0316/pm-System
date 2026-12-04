import type { OperationsState } from '../components/OperationsWorkspace'
import { appendPlainTextToRichText, richTextPlainText } from './richText'
import { commandAmount, commandDate, commandOption, type CommandRecord, type RecordCommandScope, type RecordEdit } from './recordCommands'
import { PRIORITIES, REQ_STATUSES, TASK_STATUSES, type Competitor, type ProjectStore, type Requirement } from './store'

interface Sources {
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
  patchProjects: (change: (value: ProjectStore) => ProjectStore) => Promise<void>
  patchOperations: (change: (value: OperationsState) => OperationsState) => Promise<void>
  open: (record: CommandRecord) => void
}

type Named = { id: string; name: string }
type Titled = { id: string; title: string }

function scope<T extends { id: string }>(
  noun: string, items: T[], describe: (item: T) => CommandRecord,
  save: (item: T, edit: RecordEdit) => Promise<void>, open: Sources['open'], example: string,
  options: Pick<RecordCommandScope, 'aliases' | 'context' | 'currentId'> = {},
): RecordCommandScope {
  return {
    label: `${noun}指令`, noun, ...options, records: items.map(describe), open,
    examples: [{ label: `查看${noun}`, command: `查看${noun}` }, { label: '编辑示例', command: example }],
    async apply(id, edit) {
      const item = items.find((item) => item.id === id)
      if (!item) throw new Error('这条记录已变更，请重新查询。')
      if (!edit.text.trim()) throw new Error('请在指令中写明要保存的内容。')
      await save(item, edit)
    },
  }
}

function named(row: Named, detail?: string, searchable?: CommandRecord['searchable']): CommandRecord {
  return { id: row.id, title: row.name, detail, searchable }
}

function titled(row: Titled, detail?: string, searchable?: CommandRecord['searchable']): CommandRecord {
  return { id: row.id, title: row.title, detail, searchable }
}

function patchRow<T extends { id: string }>(items: T[], id: string, patch: Partial<T>) {
  if (!items.some((item) => item.id === id)) throw new Error('这条记录已变更，请重新查询。')
  return items.map((item) => item.id === id ? { ...item, ...patch } : item)
}

function unsupported(fields: string): never {
  throw new Error(`当前模块可修改${fields}。`)
}

function richValue(existing: string, edit: RecordEdit) {
  return appendPlainTextToRichText(edit.field === '追加内容' ? existing : '', edit.text)
}

function plainValue(existing: string | undefined, edit: RecordEdit) {
  return edit.field === '追加内容' && existing ? `${existing}\n${edit.text}` : edit.text
}

function dateAfter(startDate: string | undefined, value: string) {
  const date = commandDate(value)
  if (startDate && date < startDate) throw new Error('截止日期不能早于开始日期。')
  return date
}

export function workspaceRecordCommands(key: string, source: Sources): RecordCommandScope | undefined {
  const { requirements, competitors, projects, operations, patchProjects, patchOperations, open } = source
  switch (key) {
    case 'req': return scope('需求', requirements, (row) => named(row, `${row.status} · ${row.priority}`, () => richTextPlainText(row.content)), async (row, edit) => {
      let patch: Partial<Requirement>
      switch (edit.field) {
        case '名称': patch = { name: edit.text }; break
        case '状态': patch = { status: commandOption(edit.text, REQ_STATUSES) }; break
        case '优先级': patch = { priority: commandOption(edit.text.toUpperCase(), PRIORITIES) }; break
        case '改期': case '日期': case '截止时间': patch = { launchDate: commandDate(edit.text) }; break
        case '内容': case '追加内容': patch = { content: richValue(row.content, edit) }; break
        default: unsupported('名称、状态、优先级、上线日期和正文')
      }
      await source.saveRequirement(row.id, patch, row)
    }, open, '把需求「结账页优化」改成测试中', { aliases: ['需求卡', '需求池'], currentId: source.selectedRequirement ?? undefined })

    case 'comp': return scope('竞品', competitors, (row) => named(row, row.url, row.description), async (row, edit) => {
      if (edit.field === '名称') return source.saveCompetitor(row.id, { name: edit.text }, row)
      if (edit.field === '内容' || edit.field === '追加内容') return source.saveCompetitor(row.id, { description: plainValue(row.description, edit) }, row)
      if (edit.field === '网址') {
        if (!URL.canParse(edit.text) || !/^https?:\/\//iu.test(edit.text)) throw new Error('请输入以 http:// 或 https:// 开头的网址。')
        return source.saveCompetitor(row.id, { url: edit.text }, row)
      }
      return unsupported('名称、网址和内容')
    }, open, '把竞品「参考网站」改名为「新参考网站」', { aliases: ['竞品分析'] })

    case 'workbench': {
      const project = source.selectedProject
      const tasks = project ? projects.tasks.filter((task) => task.projectId === project.id) : []
      return scope('任务', tasks, (row) => named(row, [row.status, row.priority, row.assignee && `负责人 ${row.assignee}`, row.endDate].filter(Boolean).join(' · '), () => richTextPlainText(row.content)),
        async (row, edit) => {
          let patch: Partial<typeof row>
          switch (edit.field) {
            case '名称': patch = { name: edit.text }; break
            case '负责人': patch = { assignee: edit.text }; break
            case '状态': patch = { status: edit.text === '完成' || edit.text === '已完成' ? '处理完成' : commandOption(edit.text, TASK_STATUSES) }; break
            case '优先级': patch = { priority: commandOption(edit.text.toUpperCase(), PRIORITIES) }; break
            case '改期': case '日期': case '截止时间': patch = { endDate: dateAfter(row.startDate, edit.text) }; break
            case '内容': case '追加内容': patch = { content: richValue(row.content, edit) }; break
            default: unsupported('名称、负责人、状态、优先级、截止时间和正文')
          }
          await patchProjects((current) => ({ ...current, tasks: patchRow(current.tasks, row.id, { ...patch, updatedAt: Date.now() }) }))
        }, open, '把任务「验收测试」的截止时间改到下周五', { aliases: ['项目任务'], context: project?.name ?? '请先选择项目', currentId: source.selectedTask ?? undefined })
    }

    case 'knowledge': return scope('知识库', projects.knowledgeResources, (row) => named(row, row.fileName), async (row, edit) => {
      if (edit.field !== '名称') return unsupported('资料名称')
      await patchProjects((current) => ({ ...current, knowledgeResources: patchRow(current.knowledgeResources, row.id, { name: edit.text, updatedAt: Date.now() }) }))
    }, open, '把资料「上线指南」改名为「新版上线指南」', { aliases: ['资料', '文件'] })

    case 'meeting': return scope('会议纪要', projects.meetings, (row) => titled(row, row.date, () => richTextPlainText(row.content)), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { title: edit.text }
      else if (edit.field === '日期' || edit.field === '改期') patch = { date: commandDate(edit.text) }
      else if (edit.field === '内容' || edit.field === '追加内容') patch = { content: richValue(row.content, edit) }
      else return unsupported('标题、会议日期和正文')
      await patchProjects((current) => ({ ...current, meetings: patchRow(current.meetings, row.id, { ...patch, updatedAt: Date.now() }) }))
    }, open, '给会议纪要「项目周会」补一句：周五完成验收', { aliases: ['纪要', '会议'] })

    case 'retro': return scope('复盘', projects.retros, (row) => titled(row, projects.retroTypes.find((type) => type.id === row.typeId)?.name, () => richTextPlainText(row.content)), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { title: edit.text }
      else if (edit.field === '内容' || edit.field === '追加内容') patch = { content: richValue(row.content, edit) }
      else return unsupported('标题和正文')
      await patchProjects((current) => ({ ...current, retros: patchRow(current.retros, row.id, { ...patch, updatedAt: Date.now() }) }))
    }, open, '给复盘「上线复盘」补一句：增加移动端回归测试')

    case 'ops-knowledge': return scope('资料库', operations.tutorialCards, (row) => titled(row, row.status, [row.description, row.notes].join(' ')), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { title: edit.text }
      else if (edit.field === '状态') patch = { status: commandOption(edit.text === '完成' ? '已完成' : edit.text, ['未开始', '学习中', '已完成', '待复习']) }
      else if (edit.field === '内容' || edit.field === '追加内容') patch = { notes: plainValue(row.notes, edit) }
      else return unsupported('标题、状态和备注')
      await patchOperations((current) => ({ ...current, tutorialCards: patchRow(current.tutorialCards, row.id, { ...patch, updatedAt: Date.now() }) }))
    }, open, '把资料「上线检查」的状态改成已完成', { aliases: ['资料', '教程'] })

    case 'ops-products': return scope('选品', operations.products, (row) => named(row, [row.conclusion, `售价 ${row.price} ${row.currency ?? 'CNY'}`].filter(Boolean).join(' · '), row.description), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { name: edit.text }
      else if (edit.field === '成本') patch = { cost: commandAmount(edit.text) }
      else if (edit.field === '售价') patch = { price: commandAmount(edit.text) }
      else if (edit.field === '内容' || edit.field === '追加内容') patch = { description: plainValue(row.description, edit) }
      else if (edit.field === '结论' || edit.field === '状态') patch = { conclusion: commandOption(edit.text, ['继续研究', '进入测试', '准备上架', '作为备选', '暂停']) }
      else return unsupported('名称、成本、售价、结论和描述')
      await patchOperations((current) => ({ ...current, products: patchRow(current.products, row.id, patch) }))
    }, open, '把选品「旅行收纳包」的售价改成 59.9', { aliases: ['商品', '选品库', '选品与成本'] })

    case 'ops-ads': return scope('投流', operations.campaigns, (row) => named(row, `${row.status} · 日预算 ${row.dailyBudget}`, row.notes), async (row, edit) => {
      let patch: Partial<typeof row>
      if (edit.field === '名称') patch = { name: edit.text }
      else if (edit.field === '状态') patch = { status: commandOption(edit.text, source.campaignStatuses) }
      else if (edit.field === '日预算') patch = { dailyBudget: commandAmount(edit.text) }
      else if (edit.field === '内容' || edit.field === '追加内容') patch = { notes: plainValue(row.notes, edit) }
      else return unsupported('名称、投流记录状态、日预算和备注')
      await patchOperations((current) => ({ ...current, campaigns: patchRow(current.campaigns, row.id, patch) }))
    }, open, '把投流记录「黑五测试」改成暂停', { aliases: ['投流计划', '投流记录', '投流库', '广告', '投流与数据'] })
  }
}
