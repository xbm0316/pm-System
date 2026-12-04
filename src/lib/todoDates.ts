// Chinese calendar expressions and example coverage follow Duckling's time rules.
// https://github.com/meta/duckling/blob/main/Duckling/Time/ZH/Rules.hs
const calendarPhrase = String.raw`(?:前天|昨天|昨日|今天|今日|明天|明日|后天|(?:下|本|这)?(?:周|星期|礼拜)[一二三四五六日天]|[0-9０-９]{4}(?:-[0-9０-９]{1,2}-|/[0-9０-９]{1,2}/)[0-9０-９]{1,2}|(?:[0-9０-９]{4}年)?[0-9０-９]{1,2}月[0-9０-９]{1,2}[日号])`
const number = '[0-9０-９]{1,2}|[零〇一二两三四五六七八九十]{1,3}'
const minutePhrase = `(?:[:：][0-9０-９]{2}|[点时](?: *(?:半|${number}) *分?)?)`
const clockPhrase = `(?:凌晨|清晨|早上|上午|中午|下午|傍晚|晚上)? *(?:${number}) *${minutePhrase}`
export const todoDatePhrase = `(?:${calendarPhrase}(?:[ T的]{0,3}${clockPhrase})?|${clockPhrase})`
const calendarStart = new RegExp(`^${calendarPhrase}`, 'u')
const clock = new RegExp(`^(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上)? *(${number}) *(?::(\\d{2})|[点时](?: *(半|${number}) *分?)?)$`, 'u')
const dateAliases: Record<string, number> = { 前天: -2, 昨天: -1, 昨日: -1, 今天: 0, 今日: 0, 明天: 1, 明日: 1, 后天: 2 }

function asNumber(value: string) {
  if (/^\d+$/u.test(value)) return Number(value)
  if (value === '两') return 2
  const digits = '零一二三四五六七八九'
  const [tens, ones, extra] = value.replace(/〇/gu, '零').split('十')
  if (ones === undefined) return digits.indexOf(tens)
  if (extra !== undefined || tens.length > 1 || ones.length > 1) return NaN
  const tensValue = tens ? digits.indexOf(tens) : 1
  const onesValue = ones ? digits.indexOf(ones) : 0
  return tensValue >= 1 && onesValue >= 0 ? tensValue * 10 + onesValue : NaN
}

function setCalendarDay(date: Date, day: string) {
  const absolute = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/u.exec(day) ?? /^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]$/u.exec(day)
  if (absolute) {
    const year = absolute[1] ? Number(absolute[1]) : date.getFullYear()
    const month = Number(absolute[2]) - 1
    const dateOfMonth = Number(absolute[3])
    date.setFullYear(year, month, dateOfMonth)
    return date.getMonth() === month && date.getDate() === dateOfMonth
  }
  if (day in dateAliases) {
    date.setDate(date.getDate() + dateAliases[day])
    return true
  }
  const weekday = '一二三四五六日'.indexOf(day.slice(-1).replace('天', '日')) + 1
  const difference = weekday - (date.getDay() || 7)
  const offset = day.startsWith('下') ? difference + 7 : /^[本这]/u.test(day) ? difference : (difference + 7) % 7
  date.setDate(date.getDate() + offset)
  return true
}

export function parseTodoDeadline(input: string, now: number) {
  const text = input.normalize('NFKC').trim().replace(/\s+/gu, ' ')
    .replace(/^(?:截止|完成)(?:时间|日期)?\s*(?:设置为|设为|定为|是|为|到|在)?\s*:?\s*/u, '')
    .replace(/^(?:在|到|最晚|最迟)\s*/u, '').replace(/\s*(?:(?:之?前)?截止|之?前|[。！])$/u, '').trimEnd()
  const date = new Date(now)
  const day = calendarStart.exec(text)?.[0]
  if (day && !setCalendarDay(date, day)) return
  const time = day ? text.slice(day.length).replace(/^\s*[T的]?\s*/u, '') : text
  if (day && !time) return date.setHours(23, 59, 0, 0)

  const match = clock.exec(time)
  if (!match) return
  const [, period, rawHour, clockMinutes, wordMinutes] = match
  let hour = asNumber(rawHour)
  const minute = wordMinutes === '半' ? 30 : asNumber(clockMinutes ?? wordMinutes ?? '0')
  if (period && !(hour >= 1 && hour <= 12)) return
  if (/^(?:下午|傍晚|晚上|中午)$/u.test(period ?? '')) {
    if (period === '晚上' && hour === 12) return
    hour = hour % 12 + 12
  }
  if (period === '凌晨' && hour === 12) hour = 0
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59 || (period === '上午' && hour === 12)) return
  const stamp = date.setHours(hour, minute, 0, 0)
  if (date.getHours() === hour && date.getMinutes() === minute) return stamp
}

export function todoDueDay(date: number): [start: number, end: number] {
  const day = new Date(date)
  const start = day.setHours(0, 0, 0, 0)
  const end = day.setDate(day.getDate() + 1)
  return [start, end]
}
