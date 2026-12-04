import { parseCommandTime } from './todoDates'

export interface CommandRecord {
  id: string
  title: string
  detail?: string
  searchable?: string | (() => string)
  time?: number | string
  pending?: boolean
}

export type RecordEdit = { field: string; text: string }
export type RecordIntent =
  | { kind: 'create'; title: string; time: string }
  | { kind: 'delete'; target: string }
  | { kind: 'edit'; target: string; edit: RecordEdit }
  | { kind: 'query'; term: string; pending?: boolean; time?: string }

export interface RecordCommandScope {
  label: string
  noun: string
  aliases?: string[]
  context?: string
  currentId?: string
  calendarField?: string
  records: CommandRecord[]
  canFilterPending?: boolean
  create: (title: string, at: number) => Promise<void>
  remove: (id: string) => Promise<void>
  apply: (id: string, edit: RecordEdit) => Promise<void>
  open: (record: CommandRecord) => void
}

function commandTitle(text: string) {
  const title = text.trim()
  const quoted = /^(?:「([^」]+)」|“([^”]+)”|"([^"]+)")$/u.exec(title)
  if (quoted) return (quoted[1] ?? quoted[2] ?? quoted[3]).trim()
  if (!/^[「“"]|[」”"]$/u.test(title)) return title
}

function splitArguments(text: string) {
  const quoted = /^(?:「[^」]+」|“[^”]+”|"[^"]+")/u.exec(text)?.[0]
  const separator = quoted ? text.slice(quoted.length).search(/[，,]/u) : text.search(/[，,]/u)
  if (separator < 0) return
  const end = (quoted?.length ?? 0) + separator
  const title = commandTitle(text.slice(0, end))
  if (title) return { title, parameter: text.slice(end + 1).trim() }
}

export function parseRecordCommand(input: string, { noun, aliases = [] }: Pick<RecordCommandScope, 'noun' | 'aliases'>): RecordIntent | undefined {
  const text = input.trim()
  const nouns = [noun, ...aliases]
  if (text.startsWith('查看')) {
    const query = text.slice(2).trim()
    if (!query) return
    for (const name of nouns) {
      if (query === name) return { kind: 'query', term: '' }
      if (query === '未完成的' + name) return { kind: 'query', term: '', pending: true }
      if (query.startsWith('时间为') && query.endsWith('的' + name)) {
        const time = query.slice(3, -name.length - 1).trim()
        if (time) return { kind: 'query', term: '', time }
        return
      }
    }
    if (query.startsWith('时间为')) return
    const term = commandTitle(query)
    if (term) return { kind: 'query', term }
    return
  }

  const match = /^(新增|删除|修改)([^：:\n]+)[:：]\s*(.+)$/su.exec(text)
  if (!match || !nouns.includes(match[2].trim())) return
  const [, action, , payload] = match
  if (action === '删除') {
    const target = commandTitle(payload)
    if (target && !/^(?:所有|全部)$/u.test(target)) return { kind: 'delete', target }
    return
  }

  const parts = splitArguments(payload)
  if (!parts) return
  if (action === '新增') {
    const time = /^时间为\s*(.+)$/u.exec(parts.parameter)?.[1].trim()
    if (time) return { kind: 'create', title: parts.title, time }
    return
  }
  const edit = /^([^，,\r\n]+?)\s*修改为\s*([\s\S]+)$/u.exec(parts.parameter)
  const field = edit?.[1].trim()
  const value = edit && commandTitle(edit[2])
  if (field && value) return { kind: 'edit', target: parts.title, edit: { field, text: value } }
}

export function commandExamples(noun: string, field = '名称', value = '新名称', pending = false) {
  return [
    '新增' + noun + '：名称，时间为 明天',
    '删除' + noun + '：名称',
    '修改' + noun + '：名称，' + field + ' 修改为 ' + value,
    '查看名称',
    ...(pending ? ['查看未完成的' + noun] : []),
    '查看时间为 明天 的' + noun,
  ]
}

export function commandTime(text: string, now = Date.now()) {
  const time = parseCommandTime(text, now)
  if (!time) throw new Error('时间格式有误。可用「今天」「大后天」「周五」「明天下午四点」或「2026-12-10 18:00」。')
  return time
}

export function commandDate(text: string) {
  return dateValue(commandTime(text).at)
}

export function dateValue(at: number) {
  const date = new Date(at)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return [date.getFullYear(), month, day].join('-')
}

export function commandOption<const T extends string>(text: string, choices: readonly T[]): T {
  const value = choices.find((option) => option === text)
  if (!value) throw new Error('可选值为 ' + choices.join('、') + '。')
  return value
}

export function commandAmount(text: string) {
  if (!/^\d+(?:\.\d{1,2})?$/u.test(text) || !Number.isFinite(Number(text))) throw new Error('请输入有效的非负金额。')
  return Number(text)
}
