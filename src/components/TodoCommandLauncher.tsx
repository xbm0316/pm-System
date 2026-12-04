import { IconButton } from '@astryxdesign/core/IconButton'
import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import useTodoMascotMotion from './useTodoMascotMotion'

type Point = { x: number; y: number }

interface Drag {
  pointerId: number
  start: Point
  origin: Point
  limit: Point
  point: Point
  moved: boolean
}

function paint(element: HTMLElement, { x, y }: Point) {
  element.dataset.positioned = ''
  element.style.setProperty('--mascot-x', `${x}px`)
  element.style.setProperty('--mascot-y', `${y}px`)
}

function TodoMascot({ reaction }: { reaction?: 'saving' | 'success' }) {
  return <span className="todo-command-mascot" data-reaction={reaction} aria-hidden="true">
    <span className="todo-command-mascot__follow">
      <span className="todo-command-mascot__pose">
        <span className="todo-command-mascot__float">
          <span className="todo-command-mascot__aura" />
          <span className="todo-command-mascot__layer todo-command-mascot__layer--lime" />
          <span className="todo-command-mascot__layer todo-command-mascot__layer--purple" />
          <span className="todo-command-mascot__layer todo-command-mascot__layer--cyan" />
          <span className="todo-command-mascot__core" />
          <span className="todo-command-mascot__gaze">
            <span className="todo-command-mascot__eyes"><i /><i /></span>
          </span>
        </span>
      </span>
    </span>
  </span>
}

export default function TodoCommandLauncher({ workspaceKey, open, onActivate, button, panelId, label, saving, reaction }: {
  workspaceKey: string
  open: boolean
  onActivate: () => void
  button: RefObject<HTMLButtonElement | null>
  panelId: string
  label: string
  saving: boolean
  reaction: number
}) {
  const wrapper = useRef<HTMLDivElement>(null)
  const bounds = useRef<DOMRect | null>(null)
  const drag = useRef<Drag | null>(null)
  const frame = useRef(0)
  const suppressClick = useRef(false)
  const storageKey = `jawcat.todo-mascot.v1.${workspaceKey}`
  useTodoMascotMotion(wrapper, bounds, open)

  useLayoutEffect(() => {
    const element = wrapper.current
    try {
      const point = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Point | null
      if (element && point && Number.isFinite(point.x) && Number.isFinite(point.y)) paint(element, point)
    } catch { /* The launcher remains draggable when browser storage is unavailable. */ }
    return () => cancelAnimationFrame(frame.current)
  }, [storageKey])

  function remember(point: Point) {
    try { localStorage.setItem(storageKey, JSON.stringify(point)) } catch { /* Keep the current position in memory. */ }
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || !button.current?.contains(event.target as Node)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const origin = { x: rect.left, y: rect.top }
    drag.current = {
      pointerId: event.pointerId, origin, point: origin, moved: false,
      start: { x: event.clientX, y: event.clientY },
      limit: { x: document.documentElement.clientWidth - rect.width, y: document.documentElement.clientHeight - rect.height },
    }
    suppressClick.current = false
    event.currentTarget.dataset.pressed = ''
    button.current.setPointerCapture(event.pointerId)
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || state.pointerId !== event.pointerId) return
    const dx = event.clientX - state.start.x
    const dy = event.clientY - state.start.y
    if (!state.moved && Math.hypot(dx, dy) < 5) return
    state.moved = true
    suppressClick.current = true
    state.point = {
      x: Math.max(0, Math.min(state.origin.x + dx, state.limit.x)),
      y: Math.max(0, Math.min(state.origin.y + dy, state.limit.y)),
    }
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      if (wrapper.current) {
        wrapper.current.dataset.dragging = ''
        paint(wrapper.current, state.point)
      }
    })
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || state.pointerId !== event.pointerId) return
    drag.current = null
    cancelAnimationFrame(frame.current)
    frame.current = 0
    delete event.currentTarget.dataset.pressed
    delete event.currentTarget.dataset.dragging
    bounds.current = null
    if (event.type !== 'pointerup') suppressClick.current = true
    if (state.moved) {
      paint(event.currentTarget, state.point)
      remember(state.point)
    }
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    const offset = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key]
    if (!offset || !event.altKey) return
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    const point = {
      x: Math.max(0, Math.min(rect.left + offset[0], document.documentElement.clientWidth - rect.width)),
      y: Math.max(0, Math.min(rect.top + offset[1], document.documentElement.clientHeight - rect.height)),
    }
    paint(event.currentTarget, point)
    bounds.current = null
    remember(point)
  }

  return <div ref={wrapper} className="todo-command-launcher" data-command-open={open || undefined} onPointerDown={start} onPointerMove={move}
    onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} onKeyDown={moveWithKeyboard}>
    <IconButton ref={button} label={`打开${label}`} tooltip={open ? undefined : `${label} · 可拖动`} variant="ghost"
      aria-haspopup="dialog" aria-expanded={open} aria-controls={panelId}
      onClick={(event) => { if (!event.detail || !suppressClick.current) onActivate() }}
      icon={<TodoMascot key={reaction} reaction={saving ? 'saving' : reaction ? 'success' : undefined} />} />
  </div>
}
