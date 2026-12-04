import { useEffect, useState } from 'react'
import { uid } from './store'

export interface TodoFields {
  title: string
  content: string
  dueAt: number
}

export interface Todo extends TodoFields {
  id: string
  createdAt?: number
  completedAt?: number
  deletedAt?: number
}

const HOUR = 60 * 60 * 1000
const dateTimeFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' })

export const todoStatuses = [
  { id: 'pending', title: '未完成', variant: 'neutral' },
  { id: 'done', title: '已完成', variant: 'success' },
  { id: 'overdue', title: '已超时', variant: 'error' },
] as const

export function getTodoStatus(todo: Todo, now: number) {
  if (todo.completedAt !== undefined) return 'done'
  return todo.dueAt < now ? 'overdue' : 'pending'
}

export function groupTodos(todos: Todo[], now: number) {
  const ordered = [...todos].reverse().sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
  return todoStatuses.map((status) => ({ ...status, items: ordered.filter((todo) => getTodoStatus(todo, now) === status.id) }))
}

export function formatTodoDueAt(dueAt: number) {
  return dateTimeFormat.format(dueAt)
}

export function normalizeTodos(value: unknown): Todo[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Todo => (
    item && typeof item.id === 'string' && typeof item.title === 'string'
    && typeof item.content === 'string' && Number.isFinite(item.dueAt) && Math.abs(item.dueAt) <= 8.64e15
  ))
}

export function workspaceTodoActions(update: (change: (current: Todo[]) => Todo[]) => Promise<void>) {
  function updateTodos(change: (current: Todo[]) => Todo[]) {
    return update(change).then(() => true, () => false)
  }

  async function saveTodo(fields: TodoFields, id?: string) {
    const todoId = id ?? uid()
    const saved = await updateTodos((current) => id
      ? current.map((item) => item.id === id ? { ...item, ...fields } : item)
      : [...current, { ...fields, id: todoId, createdAt: Date.now() }])
    return saved ? todoId : null
  }

  function completeTodo(id: string) {
    const completedAt = Date.now()
    return updateTodos((current) => current.map((item) => item.id === id && item.completedAt === undefined ? { ...item, completedAt } : item))
  }

  function reopenTodo(id: string) {
    return updateTodos((current) => current.map((item) => {
      if (item.id !== id || item.deletedAt !== undefined) return item
      const { completedAt, ...reopened } = item
      return reopened
    }))
  }

  function deleteTodo(id: string) {
    return updateTodos((current) => current.filter((item) => item.id !== id))
  }

  function trashTodo(id: string) {
    const deletedAt = Date.now()
    return updateTodos((current) => current.map((item) => item.id === id ? { ...item, deletedAt } : item))
  }

  function restoreTodo(id: string) {
    return updateTodos((current) => current.map((item) => {
      if (item.id !== id) return item
      const { deletedAt, ...restored } = item
      return restored
    }))
  }

  return { saveTodo, completeTodo, reopenTodo, deleteTodo, trashTodo, restoreTodo }
}

export function useTodoReminders(todos: Todo[]) {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    let timer: number | undefined
    const unfinished = todos.filter((item) => item.completedAt === undefined)

    function updateClock() {
      window.clearTimeout(timer)
      const current = Date.now()
      setNow(current)
      let nextBoundary = Infinity
      for (const item of unfinished) {
        if (item.dueAt <= current) continue
        const reminderStart = item.dueAt - HOUR
        nextBoundary = Math.min(nextBoundary, reminderStart > current ? reminderStart : item.dueAt)
      }
      if (Number.isFinite(nextBoundary)) {
        timer = window.setTimeout(updateClock, Math.min(nextBoundary - current, 2_147_483_647))
      }
    }

    updateClock()
    document.addEventListener('visibilitychange', updateClock)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', updateClock)
    }
  }, [todos])

  return todos.filter((item) => item.completedAt === undefined && item.dueAt > now && item.dueAt - now <= HOUR)
    .sort((a, b) => a.dueAt - b.dueAt)
}
