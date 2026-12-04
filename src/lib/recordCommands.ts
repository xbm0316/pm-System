import { commandTitle, parseTodoDeadline } from './todoCommands'

export interface CommandRecord {
  id: string
  title: string
  detail?: string
  searchable?: string | (() => string)
}

export type RecordEdit = { field: string; text: string }
export type RecordIntent = { kind: 'query'; term: string; open: boolean } | { kind: 'edit'; target: string; edit: RecordEdit }

export interface RecordCommandScope {
  label: string
  noun: string
  aliases?: string[]
  context?: string
  currentId?: string
  examples: { label: string; command: string }[]
  records: CommandRecord[]
  apply: (id: string, edit: RecordEdit) => Promise<void>
  open: (record: CommandRecord) => void
}

function keyWithoutPrefix(input: string, labels: string[]) {
  const value = input.trim().replace(/^[:：]/u, '').trim()
  const label = labels.find((text) => value.startsWith(text) && /^[\s「“"]|^$/u.test(value.slice(text.length)))
  return commandTitle(label ? value.slice(label.length) : value)
}

export function parseRecordCommand(input: string, scope: Pick<RecordCommandScope, 'noun' | 'aliases'>): RecordIntent | undefined {
  const text = input.trim().replace(/[。！？!?]$/u, '')
  const labels = [scope.noun, ...(scope.aliases ?? [])].sort((a, b) => b.length - a.length)
  const query = /^(查一下|查找|搜索|查询|查看|打开|列出|查)\s*(.*)$/u.exec(text)
  if (query) {
    const value = query[2].replace(/^(?:所有|全部)/u, '')
    return { kind: 'query', term: keyWithoutPrefix(value, labels), open: query[1] === '打开' }
  }

  const edit = /^(?:把|将)\s*(.+?)\s*(?:的)?(上线日期|上线时间|截止日期|截止时间|会议日期|日期|状态|优先级|负责人|正文|内容|备注|标题|名称|网址|售价|成本|日预算|结论)\s*(?:改成|改到|改为|设为|设成|调整为|调整到|调到|换成|替换为)\s*[:：]?\s*(.+)$/su.exec(text)
  const append = /^(?:给|在)\s*(.+?)(?:的)?(?:正文|内容|备注)?(?:末尾)?\s*(?:补一句|补充|追加)\s*[:：]\s*(.+)$/su.exec(input.trim())
  const short = /^(?:把|将)\s*(.+?)\s*(改到|移到|改成|改为|提到|设为|重命名为|改名为)\s*(.+)$/su.exec(text)
  const complete = /^(?:标记完成|完成)\s*(.+)$/u.exec(text)
  const rawTarget = keyWithoutPrefix(edit?.[1] ?? append?.[1] ?? short?.[1] ?? complete?.[1] ?? '', labels)
  const current = /^(?:当前|这条|这个|这张)(.+)$/u.exec(rawTarget)
  const target = current && labels.includes(current[1]) ? '当前' : rawTarget
  if (!target || /^(所有|全部)$/u.test(target)) return

  if (edit) {
    const field = ['上线时间', '上线日期', '会议日期'].includes(edit[2]) ? '日期'
      : ['截止日期', '截止时间'].includes(edit[2]) ? '截止时间'
        : ['正文', '内容', '备注'].includes(edit[2]) ? '内容'
          : edit[2] === '标题' ? '名称' : edit[2]
    return { kind: 'edit', target, edit: { field, text: commandTitle(edit[3]) } }
  }
  if (append) return { kind: 'edit', target, edit: { field: '追加内容', text: append[2].trim() } }
  if (complete) return { kind: 'edit', target, edit: { field: '状态', text: '完成' } }
  if (short) {
    const value = commandTitle(short[3])
    const field = /^(?:重命名为|改名为)$/u.test(short[2]) ? '名称'
      : /^p[0-3]$/iu.test(value) ? '优先级'
        : /^(?:改到|提到)$/u.test(short[2]) && parseTodoDeadline(value, Date.now()) !== undefined ? '改期' : '状态'
    return { kind: 'edit', target, edit: { field, text: value } }
  }
}

export function commandDate(text: string) {
  const value = parseTodoDeadline(text, Date.now())
  if (value === undefined) throw new Error('没有识别出日期。可用「明天」「下周五」或 YYYY-MM-DD。')
  const date = new Date(value)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function commandOption<const T extends string>(text: string, choices: readonly T[]): T {
  const value = choices.find((option) => option === text)
  if (!value) throw new Error(`可选值为 ${choices.join('、')}。`)
  return value
}

export function commandAmount(text: string) {
  if (!/^\d+(?:\.\d{1,2})?$/u.test(text) || !Number.isFinite(Number(text))) throw new Error('请输入有效的非负金额。')
  return Number(text)
}
