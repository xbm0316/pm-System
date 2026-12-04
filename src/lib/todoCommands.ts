import type { Todo } from './todos'
import { parseTodoDeadline, todoDatePhrase, todoDueDay } from './todoDates'

export { parseTodoDeadline } from './todoDates'

type Change =
  | { kind: 'complete' | 'reopen' | 'trash' | 'restore' }
  | { kind: 'rename' | 'append' | 'replace'; text: string }
  | { kind: 'reschedule'; dueAt?: number }

type QueryFilter = 'all' | 'open' | 'done' | 'overdue' | 'trash'

export type TodoCommand =
  | { kind: 'create'; title: string; dueAt?: number }
  | { kind: 'query'; filter: QueryFilter; term: string; dueDay?: [number, number]; open?: boolean }
  | { kind: 'change'; target: string; change: Change }

export function commandTitle(text: string) {
  const title = text.trim()
  const quoted = /^(?:「(.+)」|“(.+)”|"(.+)")$/u.exec(title)
  return (quoted ? quoted.slice(1).find(Boolean) ?? '' : title).trim()
}

const todoLabel = /^待办(?:事项)?\s*/u
const dateCapture = '(?<date>' + todoDatePhrase + ')'
const dateAtFront = new RegExp('^' + dateCapture + '(?:截止)?(?:的)?', 'u')
const queryVerb = /^(查看|查询|查找|搜索|查一下|列出|显示|找一下|打开|查)\s*/u
const askingForTodos = new RegExp('^(?:我)?(?:(?:在)?' + dateCapture + '(?:还)?)?(?:还有|有)(?:哪些|什么)(?:事情|事|待办(?:事项)?)(?:要(?:做|完成)|需要(?:做|完成)|没完成)?$', 'u')
const queryStatus: Record<string, QueryFilter> = { 未完成: 'open', 已完成: 'done', 已超时: 'overdue', 超时: 'overdue', 回收站: 'trash' }
const statusAtFront = /^(未完成|已完成|已超时|超时|回收站)(?:的)?(?=待办|$)/u
const polite = /^(?:麻烦(?:你)?|请)(?:帮我)?\s*|^帮我\s*/u

const explicitCreate = /^(?:新增|新建|添加|加个|创建)(?:一[个条])?\s*待办(?:事项)?\s*[：:]?\s*(?<title>.+)$/u
const namedTitle = /^(?:「[^」]+」|“[^”]+”|"[^"]+")/u
const deadlineSuffix = /^(?:[，,]\s*)?(?:的)?截止(?:时间|日期)?\s*(?:设置为|设为|定为|是|为|到|在)?\s*[:：]?\s*(.*)$/u
const dateSuffix = new RegExp('^[，,]\\s*' + dateCapture + '(?:之前|前|截止)?$', 'u')
const dateLead = /^(?:前天|昨天|昨日|今天|今日|明天|明日|后天|(?:下|本|这)?(?:周|星期|礼拜)|[0-9０-９]+(?:[-年/月]))/u
const naturalModality = /^(?:已|(?:完成|做完|提交|交|发|写完|处理完)了|没有|没(?:有|做|发|交|写|完|提)|还没|不用|不必|不要|不需要|不一定|别|可能|也许|是不是|能否|能不能|要不要|是否|大概|预计|如果|假如|[：:，,])/u
const missingTitle = /^(?:完成|(?:完成的事情|做的事情?|完成的)(?:是)?\s*[:：]?)$/u

// Longer sentence structures run first so labels and date words stay out of the title.
const createPhrases = [
  new RegExp('^(?<prefix>(?:我(?:想|需要|打算|得)?\\s*)?(?:最晚|最迟)?(?:在)?\\s*' + dateCapture +
    '\\s*(?:(?:之前|前)\\s*)?(?:要完成的事情是|要做的(?:事情|事)是|需要完成的是|要完成|需要|得|要|记得)\\s*[:：]?\\s*)(?<title>.+)$', 'u'),
  new RegExp('^(?<prefix>(?:我(?:想|需要|打算|得)?\\s*)?(?:最晚|最迟|在)\\s*' + dateCapture +
    '(?:之前|前)?\\s*(?:完成\\s*[:：]?)?)(?<title>.+)$', 'u'),
  new RegExp('^(?<prefix>' + dateCapture + '(?:之前|前)?\\s*)(?<title>(?:把|发|交|做|提交|整理|完成|处理).+)$', 'u'),
  new RegExp('^(?<title>.+?)\\s*(?:这件事|[，,]\\s*)?(?:最晚|最迟|安排在|定在|的截止(?:时间|日期)(?:是|为)|截止(?:时间|日期)?(?:是|为|到|在)?)\\s*[:：]?\\s*' + dateCapture + '$', 'u'),
  new RegExp('^(?<title>.+?)\\s*(?:这件事|[，,]\\s*)?' + dateCapture + '\\s*(?:之前|前)?\\s*(?:要|得|必须)?(?:完成|截止)$', 'u'),
  new RegExp('^(?<title>.+?)\\s*(?:最晚|最迟)?\\s*' + dateCapture + '\\s*(?:之前|前)?\\s*(?:要|得|必须)(?<action>提交|发(?:出去)?|交(?:上去)?|写完|做完|处理)$', 'u'),
  /^(?<prefix>(?:记一下|记一项|待办记一笔|记一条待办)\s*[:：，,]?\s*)(?<title>.+)$/u,
  /^(?<prefix>把|将)(?<title>.+?)\s*(?:加到|加入|放进|放到|记到)待办(?:事项)?$/u,
]

const changePhrases = [
  { kind: 'append', pattern: /^(?:给|在)(?<target>.+?)(?:的内容|的正文)?(?:末尾)?\s*(?:追加|补一句|补充(?:内容)?)\s*[：:]\s*(?<value>[\s\S]+)$/u },
  { kind: 'replace', pattern: /^(?:把|将)(?<target>.+?)(?:的)?(?:正文|内容)\s*(?:改成|改为|替换为)\s*[：:]?\s*(?<value>[\s\S]+)$/u },
  { kind: 'rename', pattern: /^(?:(?:把|将)(?<target>.+?)\s*(?:(?:的)?(?:标题|名称)\s*(?:改成|改为)|重命名为|改名为|改名叫))\s*[：:]?\s*(?<value>.+)$/u },
  { kind: 'reschedule', pattern: /^(?:把|将)(?<target>.+?)\s*(?:(?:的)?(?:截止|完成)(?:时间|日期)\s*(?:改成|改为|改到|调整到|设为)|改到|推迟到|提前到|延到|挪到)\s*[：:]?\s*(?<value>.*)$/u },
  { kind: 'reopen', pattern: /^(?:把|将)(?<target>.+?)\s*(?:标记为未完成|标为未完成|设为未完成|改回未完成|恢复为未完成)$/u },
  { kind: 'complete', pattern: /^(?:把|将)(?<target>.+?)\s*(?:标记为(?:已)?完成|标为完成|标记完成|设为已完成|完成)$/u },
  { kind: 'complete', pattern: /^(?:完成|勾掉)\s*(?<target>.+)$/u },
  { kind: 'trash', pattern: /^(?:删除|删掉|移除)\s*(?<target>.+)$/u },
  { kind: 'trash', pattern: /^(?:把|将)(?<target>.+?)\s*(?:移入|丢进|放进)回收站$/u },
  { kind: 'restore', pattern: /^(?:撤销删除|恢复)\s*(?<target>.+)$/u },
  { kind: 'restore', pattern: /^(?:把|将)(?<target>.+?)\s*从回收站恢复$/u },
] as const
const changeHint = /追加|补充|补一句|改成|改为|改到|改名|改回|替换为|调整到|设为|推迟到|提前到|延到|挪到|完成|勾掉|删除|删掉|移除|回收站|恢复/u

function queryCommand(text: string, now: number): TodoCommand | undefined {
  const question = askingForTodos.exec(text)
  const verb = queryVerb.exec(text)
  if (!question && !verb) return
  let term = text.slice(verb?.[0].length ?? 0).trim().replace(/^(?:全部|所有)(?=待办|$)/u, '')
  const fromDate = dateAtFront.exec(term)
  // A leading date in a bare keyword is part of its title unless followed by a query qualifier.
  const qualifier = fromDate && /^(?:待办|未完成|已完成|已超时|超时|回收站|$)/u.test(term.slice(fromDate[0].length).trimStart())
  const date = question?.groups?.date ?? (qualifier ? fromDate?.groups?.date : undefined)
  const day = date ? parseTodoDeadline(date, now) : undefined
  if (date && day === undefined) return
  if (qualifier && fromDate) term = term.slice(fromDate[0].length).trimStart()

  const status = statusAtFront.exec(term)
  if (status) term = term.slice(status[0].length)
  term = commandTitle(term.replace(todoLabel, ''))
  return {
    kind: 'query', filter: status ? queryStatus[status[1]] : question ? 'open' : 'all',
    term: question ? '' : term,
    ...(day !== undefined ? { dueDay: todoDueDay(day) } : {}),
    ...(verb?.[1] === '打开' ? { open: true } : {}),
  }
}

function createCommand(title: string, date: string | undefined, now: number): TodoCommand | undefined {
  const text = title.replace(/[，,]\s*$/u, '').trim()
  const name = commandTitle(text)
  if (!name || (/^[「“"]/u.test(text) && name === text)) return
  return { kind: 'create', title: name, dueAt: date === undefined ? new Date(now).setHours(23, 59, 0, 0) : parseTodoDeadline(date, now) }
}

function explicitCreateCommand(body: string, now: number) {
  const quoted = namedTitle.exec(body)?.[0]
  if (!quoted && /^[「“"]/u.test(body)) return
  // A comma stays in the title unless what follows is a deadline.
  const deadlineIndex = quoted?.length ?? body.search(/(?:的)?截止(?:时间|日期)?(?=\s*(?:设置为|设为|定为|是|为|到|在|[：:]|今天|今日|明天|明日|后天|周|星期|下周|\d))/u)
  const comma = body.search(/[，,]/u)
  const titleEnd = deadlineIndex >= 0 ? deadlineIndex : comma
  if (titleEnd >= 0) {
    const suffix = body.slice(titleEnd).trim().replace(/\s+/gu, ' ')
    const due = deadlineSuffix.exec(suffix)?.[1] ?? dateSuffix.exec(suffix)?.groups?.date
    if (due !== undefined) return createCommand(body.slice(0, titleEnd).trim(), due, now)
    if (dateLead.test(suffix.replace(/^[，,]\s*/u, ''))) return createCommand(body.slice(0, titleEnd).trim(), '', now)
    if (quoted && suffix) return
  }
  return createCommand(body, undefined, now)
}

function naturalCreateCommand(text: string, now: number) {
  if (naturalModality.test(text)) return
  // Collapse spacing for matching to avoid backtracking across repeated spaces, then copy the original title.
  const spaces: { index: number; skipped: number }[] = []
  let skipped = 0
  const compact = text.replace(/\s{2,}/gu, (run, index: number) => {
    spaces.push({ index: index - skipped, skipped: skipped + run.length - 1 })
    skipped += run.length - 1
    return ' '
  })
  function originalIndex(index: number) {
    let skipped = 0
    for (const space of spaces) {
      if (space.index >= index) break
      skipped = space.skipped
    }
    return index + skipped
  }
  for (const pattern of createPhrases) {
    const match = pattern.exec(compact)?.groups
    if (!match) continue
    const start = match.prefix?.length ?? 0
    const title = text.slice(originalIndex(start), originalIndex(start + match.title.length)).trim()
    if (naturalModality.test(title) || missingTitle.test(title)) return
    if (!match.date) return explicitCreateCommand(title, now)
    const action = match.action?.replace(/(?:出去|上去)$/u, '')
    return createCommand(action ? action + commandTitle(title) : title, match.date, now)
  }
}

export function parseTodoCommand(raw: string, now = Date.now()): TodoCommand | undefined {
  const input = raw.trim().replace(polite, '').replace(/^(把|将|给|在)\s+/u, '$1')
  const simple = input.replace(/[。！？!?]+$/u, '').trimEnd()
  const query = queryCommand(simple, now)
  if (query) return query
  if (/[？?][。！？!?]*$/u.test(input) || /(?:吗|么|是不是|能不能)$/u.test(simple)) return

  const explicit = explicitCreate.exec(simple)?.groups?.title
  if (explicit) return explicitCreateCommand(explicit, now)

  const change = changeHint.test(input) ? parseTodoChange(input, simple, now) : undefined
  return change ?? naturalCreateCommand(simple, now)
}

function parseTodoChange(input: string, simple: string, now: number): TodoCommand | undefined {
  for (const { kind, pattern } of changePhrases) {
    const match = pattern.exec(kind === 'append' || kind === 'replace' ? input : simple)?.groups
    if (!match) continue
    const target = commandTitle(match.target.trim().replace(todoLabel, ''))
    if (!target || /^(?:所有|全部)(?:待办(?:事项)?)?$/u.test(target)) return
    if (kind === 'reschedule') return { kind: 'change', target, change: { kind, dueAt: parseTodoDeadline(match.value, now) } }
    if (kind === 'rename' || kind === 'append' || kind === 'replace') {
      const text = kind === 'rename' ? commandTitle(match.value) : match.value.trim()
      if (text) return { kind: 'change', target, change: { kind, text } }
      return
    }
    return { kind: 'change', target, change: { kind } }
  }
}

export function matchTodoTitle<T extends Pick<Todo, 'id' | 'title'>>(todos: T[], target: string, currentId?: string) {
  if (/^(?:这条(?:待办|记录|任务)?|这个(?:待办|任务)?|这张(?:卡片?)?|当前(?:待办|记录|任务)?)$/u.test(target)) {
    return { exact: true, matches: todos.filter((item) => item.id === currentId) }
  }
  const title = target.trim().toLowerCase()
  const identical: T[] = []
  const partial: T[] = []
  for (const item of todos) {
    const candidate = item.title.trim().toLowerCase()
    if (candidate === title) identical.push(item)
    else if (!identical.length && candidate.includes(title)) partial.push(item)
  }
  return identical.length ? { exact: true, matches: identical } : { exact: false, matches: partial }
}
