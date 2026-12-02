import { IconButton } from '@astryxdesign/core/IconButton'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import Icon from './Icon'
import { useOperationsCanvas, type CanvasPoint } from './OperationsCanvas'

const targetSelector = '[data-canvas-link-target]'

export function canvasPosition(node: HTMLElement | null | undefined, canvas: ReturnType<typeof useOperationsCanvas>) {
  const bounds = node?.getBoundingClientRect()
  return bounds && canvas ? canvas.toWorldPoint({ x: bounds.left, y: bounds.top }) : null
}

export function useCanvasLinks(onConnect: (cardId: string, target: string) => void, canConnect?: (cardId: string, target: string) => boolean) {
  const canvas = useOperationsCanvas()
  const enabled = Boolean(canvas)
  const [wire, setWire] = useState<{ cardId: string; start: CanvasPoint } | null>(null)
  const drag = useRef<{ pointerId: number; client: CanvasPoint; start: CanvasPoint; moved: boolean } | null>(null)
  const skipClick = useRef(false)
  const previewPath = useRef<SVGPathElement>(null)
  const previewLine = useRef('')
  const previewFrame = useRef(0)
  const pointer = useRef<CanvasPoint>({ x: 0, y: 0 })
  const highlighted = useRef<HTMLElement | null>(null)
  const active = Boolean(enabled && wire)

  const clearPreview = useCallback(() => {
    cancelAnimationFrame(previewFrame.current)
    previewFrame.current = 0
    highlighted.current?.removeAttribute('data-connect-target')
    highlighted.current = null
  }, [])

  useEffect(() => clearPreview, [clearPreview])

  useEffect(() => {
    if (enabled) return
    drag.current = null
    clearPreview()
    setWire(null)
  }, [enabled, clearPreview])

  useEffect(() => {
    if (!active) return
    function cancel(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      drag.current = null
      clearPreview()
      setWire(null)
    }
    document.addEventListener('keydown', cancel)
    return () => document.removeEventListener('keydown', cancel)
  }, [active, clearPreview])

  useLayoutEffect(() => {
    if (wire) previewPath.current?.setAttribute('d', previewLine.current)
  }, [wire])

  function targetAt(cardId: string, point: CanvasPoint) {
    const element = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>(targetSelector)
    const target = element?.dataset.canvasLinkTarget
    return target && (canConnect?.(cardId, target) ?? true) ? element : null
  }

  function startPreview(cardId: string, start: CanvasPoint) {
    clearPreview()
    previewLine.current = `M ${start.x} ${start.y} L ${start.x} ${start.y}`
    setWire({ cardId, start })
  }

  function movePreview(cardId: string, start: CanvasPoint, point: CanvasPoint) {
    if (!canvas) return
    const current = canvas
    pointer.current = point
    if (previewFrame.current) return
    // Keep pointer motion off the board's React render path.
    previewFrame.current = requestAnimationFrame(() => {
      previewFrame.current = 0
      const client = pointer.current
      const end = current.toWorldPoint(client)
      previewLine.current = `M ${start.x} ${start.y} L ${end.x} ${end.y}`
      previewPath.current?.setAttribute('d', previewLine.current)

      const next = targetAt(cardId, client) ?? null
      if (next === highlighted.current) return
      highlighted.current?.removeAttribute('data-connect-target')
      next?.setAttribute('data-connect-target', '')
      highlighted.current = next
    })
  }

  function connect(target: string) {
    if (!wire || !(canConnect?.(wire.cardId, target) ?? true)) return
    clearPreview()
    onConnect(wire.cardId, target)
    setWire(null)
  }

  function updatePointer(event: PointerEvent<HTMLDivElement>) {
    if (!canvas || !wire || drag.current || event.pointerType !== 'mouse'
      || !(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return
    movePreview(wire.cardId, wire.start, { x: event.clientX, y: event.clientY })
  }

  function linkButton(cardId: string, title: string) {
    if (!canvas) return null
    const current = canvas
    function anchor(button: HTMLButtonElement) {
      const box = button.getBoundingClientRect()
      return current.toWorldPoint({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
    }
    function finish(event: PointerEvent<HTMLButtonElement>) {
      const start = drag.current
      if (!start || start.pointerId !== event.pointerId) return
      drag.current = null
      if (!start.moved) return
      skipClick.current = true
      clearPreview()
      const target = event.type === 'pointerup' ? targetAt(cardId, { x: event.clientX, y: event.clientY })?.dataset.canvasLinkTarget : undefined
      if (target) onConnect(cardId, target)
      setWire(null)
    }
    return <IconButton label={`连接 ${title}`} className="ops-canvas-link-action"
      variant="secondary" size="sm" icon={<Icon name="link" size={14} />} aria-pressed={wire?.cardId === cardId}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return
        skipClick.current = false
        drag.current = {
          pointerId: event.pointerId, client: { x: event.clientX, y: event.clientY },
          start: anchor(event.currentTarget), moved: false,
        }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (!start || start.pointerId !== event.pointerId) return
        const point = { x: event.clientX, y: event.clientY }
        if (!start.moved) {
          if (Math.hypot(point.x - start.client.x, point.y - start.client.y) < 5) return
          start.moved = true
          startPreview(cardId, start.start)
        }
        movePreview(cardId, start.start, point)
      }}
      onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
      onClick={(event) => {
        event.stopPropagation()
        if (skipClick.current && event.detail !== 0) { skipClick.current = false; return }
        if (wire?.cardId === cardId) {
          clearPreview()
          setWire(null)
        } else startPreview(cardId, anchor(event.currentTarget))
      }} />
  }

  const preview = active && <>
    <svg className="ops-canvas-preview-wire" aria-hidden="true">
      <path ref={previewPath} />
    </svg>
    <span className="sr-only" role="status">选择要连接的分组，按 Esc 取消</span>
  </>

  function targetProps(target: string) {
    return {
      targetType: target,
      onConnect: active && wire && (canConnect?.(wire.cardId, target) ?? true) ? () => connect(target) : undefined,
    }
  }

  return { updatePointer, linkButton, targetProps, preview }
}
