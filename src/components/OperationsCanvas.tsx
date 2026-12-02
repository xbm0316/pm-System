import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { IconButton } from '@astryxdesign/core/IconButton'
import { VStack } from '@astryxdesign/core/Layout'
import { Popover } from '@astryxdesign/core/Popover'
import { Toolbar } from '@astryxdesign/core/Toolbar'
import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode,
} from 'react'
import Icon from './Icon'

export type OperationsView = 'canvas' | 'list'
export type CanvasPoint = { x: number; y: number }
type Point = CanvasPoint
type CanvasCreation = { kind: 'type' | 'card'; at: Point }
type Camera = Point & { scale: number }
type Positions = Record<string, Point>

const origin: Point = { x: 0, y: 0 }
const initialCamera: Camera = { ...origin, scale: 1 }
const minZoom = 0.35
const maxZoom = 2
const positionLimit = 100_000
const interactive = 'button, a, input, textarea, select, [contenteditable], [role="button"]'
const canvasContent = `${interactive}, [data-canvas-card], [data-canvas-group-heading], [data-canvas-control], dialog[open]`
export function isEmptyOperationsCanvas(target: EventTarget | null) {
  return target instanceof Element && !target.closest(canvasContent)
}
const canvasAddLabels: Partial<Record<string, string>> = {
  'ops-knowledge': '新增卡片', 'ops-products': '新增选品', 'ops-ads': '新增投流数据', todos: '新增待办',
  req: '新增需求', comp: '新增竞品',
}

const CanvasContext = createContext<{
  getScale: () => number
  positions: Positions
  savePosition: (id: string, point: Point | null) => void
  toWorldPoint: (point: Point) => Point
  creation: CanvasCreation | null
  clearCreation: () => void
} | null>(null)
const CardMovementContext = createContext(false)

export function useOperationsCardMoving() {
  return useContext(CardMovementContext)
}

export function useOperationsCanvas() {
  return useContext(CanvasContext)
}

function readPositions(storageKey: string): Positions {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
    return Object.fromEntries(Object.entries(saved).filter(([, point]) =>
      point && Number.isFinite(point.x) && Number.isFinite(point.y)
      && Math.abs(point.x) <= positionLimit && Math.abs(point.y) <= positionLimit,
    ))
  } catch {
    return {}
  }
}

function scaleCamera(camera: Camera, nextScale: number, anchor: Point): Camera {
  const scale = Math.min(maxZoom, Math.max(minZoom, nextScale))
  const ratio = scale / camera.scale
  return { x: anchor.x - (anchor.x - camera.x) * ratio, y: anchor.y - (anchor.y - camera.y) * ratio, scale }
}

export default function OperationsCanvas({ workspaceKey, module, view, focusRequest, onCreate, children }: {
  workspaceKey: string
  module: string
  view: OperationsView
  focusRequest: { id: string } | null
  onCreate: (module: string) => void
  children: ReactNode
}) {
  const storageKey = `jawcat.operations-canvas.v1.${workspaceKey}`
  const [positions, setPositions] = useState(() => readPositions(storageKey))
  const cameras = useRef<Record<string, Camera>>({})
  const paintedCamera = useRef(initialCamera)
  const cameraFrame = useRef(0)
  const [zoomScale, setZoomScale] = useState(initialCamera.scale)
  const [panning, setPanning] = useState(false)
  const [addPoint, setAddPoint] = useState<Point | null>(null)
  const [creation, setCreation] = useState<CanvasCreation | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const pan = useRef<{ pointerId: number; client: Point; camera: Camera; moved: boolean; dismissEditor: boolean } | null>(null)
  const skipPanClick = useRef(false)
  const isCanvas = view === 'canvas'
  const addLabel = isCanvas ? canvasAddLabels[module] : undefined

  const savePosition = useCallback((id: string, point: Point | null) => {
    setPositions((current) => {
      if (!point) {
        const next = { ...current }
        delete next[id]
        return next
      }
      return { ...current, [id]: point }
    })
  }, [])

  const paintCamera = useCallback((next: Camera | null) => {
    if (!world.current) return
    paintedCamera.current = next ?? initialCamera
    world.current.style.transform = next ? `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.scale})` : ''
    setZoomScale(paintedCamera.current.scale)
  }, [])

  const updateCamera = useCallback((update: (previous: Camera) => Camera, immediate = false) => {
    const previous = cameras.current[module] ?? initialCamera
    const next = update(previous)
    const changed = next.x !== previous.x || next.y !== previous.y || next.scale !== previous.scale
    if (!changed && (!immediate || !cameraFrame.current)) return
    cameras.current[module] = next
    if (immediate) {
      cancelAnimationFrame(cameraFrame.current)
      cameraFrame.current = 0
      paintCamera(next)
      return
    }
    // Coalesce wheel and pointer events without publishing camera motion to the board.
    if (cameraFrame.current) return
    cameraFrame.current = requestAnimationFrame(() => {
      cameraFrame.current = 0
      paintCamera(cameras.current[module])
    })
  }, [module, paintCamera])

  useLayoutEffect(() => {
    paintCamera(isCanvas ? (cameras.current[module] ?? initialCamera) : null)
    return () => {
      cancelAnimationFrame(cameraFrame.current)
      cameraFrame.current = 0
    }
  }, [isCanvas, module, paintCamera])

  const getScale = useCallback(() => paintedCamera.current.scale, [])
  const toWorldPoint = useCallback(({ x, y }: Point) => {
    const bounds = world.current?.getBoundingClientRect()
    const scale = getScale()
    return bounds ? { x: (x - bounds.left) / scale, y: (y - bounds.top) / scale } : origin
  }, [getScale])
  const clearCreation = useCallback(() => setCreation(null), [])
  const canvas = useMemo(() => ({ getScale, positions, savePosition, toWorldPoint, creation, clearCreation }),
    [getScale, positions, savePosition, toWorldPoint, creation, clearCreation])

  useEffect(() => {
    setAddPoint(null)
    setCreation(null)
  }, [module, view])

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(positions)) } catch { /* Layout remains available in memory. */ }
  }, [positions, storageKey])

  useEffect(() => {
    const surface = viewport.current
    if (!isCanvas || !surface) return
    const target = surface
    function onWheel(event: WheelEvent) {
      if (pan.current || (event.target instanceof Element && event.target.closest('[data-canvas-control]:not([data-wire-id]), dialog[open]'))) return
      event.preventDefault()
      const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? target.clientHeight : 1
      if (event.ctrlKey || event.metaKey) {
        const bounds = target.getBoundingClientRect()
        const anchor = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
        updateCamera((previous) => scaleCamera(previous, previous.scale * Math.exp(-event.deltaY * factor * 0.002), anchor))
      } else {
        const horizontal = event.shiftKey && event.deltaX === 0
        updateCamera((previous) => ({ ...previous, x: previous.x - (horizontal ? event.deltaY : event.deltaX) * factor, y: previous.y - (horizontal ? 0 : event.deltaY) * factor }))
      }
    }
    surface.addEventListener('wheel', onWheel, { passive: false })
    return () => surface.removeEventListener('wheel', onWheel)
  }, [isCanvas, updateCamera])

  function startPan(event: PointerEvent<HTMLDivElement>) {
    if (!isCanvas || !event.isPrimary || event.button !== 0 || !(event.target instanceof Element)
      || !event.currentTarget.contains(event.target)) return
    skipPanClick.current = false
    const onWire = event.target.closest('[data-wire-id]')
    if (!onWire && event.target.closest(canvasContent)) return
    pan.current = {
      pointerId: event.pointerId, client: { x: event.clientX, y: event.clientY },
      camera: cameras.current[module] ?? initialCamera, moved: false,
      dismissEditor: !onWire && Boolean(document.activeElement?.closest('[data-canvas-inline-edit]')),
    }
    // Keep a short press on a wire available to its click handler.
    if (!onWire) event.currentTarget.setPointerCapture(event.pointerId)
  }

  function movePan(event: PointerEvent<HTMLDivElement>) {
    const start = pan.current
    if (!start || start.pointerId !== event.pointerId) return
    const x = event.clientX - start.client.x
    const y = event.clientY - start.client.y
    if (!start.moved) {
      if (Math.hypot(x, y) < 5) return
      event.currentTarget.setPointerCapture(event.pointerId)
      start.moved = true
      setPanning(true)
    }
    updateCamera(() => ({ ...start.camera, x: start.camera.x + x, y: start.camera.y + y }))
  }

  function stopPan(event: PointerEvent<HTMLDivElement>) {
    if (event.type === 'lostpointercapture' && event.target !== event.currentTarget) return
    if (pan.current?.pointerId !== event.pointerId) return
    skipPanClick.current = pan.current.moved || pan.current.dismissEditor
    pan.current = null
    setPanning(false)
  }

  function startCreation(kind: CanvasCreation['kind']) {
    const surface = viewport.current?.getBoundingClientRect()
    if (!addPoint || !surface) return
    setAddPoint(null)
    if (module !== 'ops-knowledge' && module !== 'todos') {
      onCreate(module)
      return
    }
    setCreation({ kind, at: toWorldPoint({ x: surface.left + addPoint.x, y: surface.top + addPoint.y }) })
  }

  function openBlankMenu(event: MouseEvent<HTMLDivElement>) {
    if (!addLabel || addPoint || skipPanClick.current || !(event.target instanceof Element) || !event.currentTarget.contains(event.target)
      || !isEmptyOperationsCanvas(event.target)) return
    const bounds = event.currentTarget.getBoundingClientRect()
    setAddPoint({ x: event.clientX - bounds.left, y: event.clientY - bounds.top })
  }

  function zoom(multiplier: number) {
    const surface = viewport.current
    if (!surface) return
    updateCamera((previous) => scaleCamera(previous, previous.scale * multiplier, { x: surface.clientWidth / 2, y: surface.clientHeight / 2 }), true)
  }

  function resetCamera() {
    updateCamera(() => initialCamera, true)
  }

  function panWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (!isCanvas || event.target !== event.currentTarget) return
    if (addLabel && (event.key === 'Enter' || event.key === 'ContextMenu')) {
      event.preventDefault()
      setAddPoint({ x: Math.min(100, event.currentTarget.clientWidth / 4), y: Math.min(96, event.currentTarget.clientHeight / 4) })
      return
    }
    const shift = arrowDirection(event.key)
    if (!shift && event.key !== 'Home') return
    event.preventDefault()
    if (!shift) resetCamera()
    else updateCamera((previous) => ({ ...previous, x: previous.x - shift.x * 64, y: previous.y - shift.y * 64 }))
  }

  function revealCard(card: HTMLElement, container: HTMLElement) {
    const surface = container.getBoundingClientRect()
    const bounds = card.getBoundingClientRect()
    const margin = surface.width > 480 ? 96 : 72
    const x = Math.max(0, surface.left + margin - bounds.left) || Math.min(0, surface.right - 16 - bounds.right)
    const y = Math.max(0, surface.top + 16 - bounds.top) || Math.min(0, surface.bottom - 48 - bounds.bottom)
    if (x || y) updateCamera((previous) => ({ ...previous, x: previous.x + x, y: previous.y + y }), true)
  }

  useLayoutEffect(() => {
    const surface = viewport.current
    if (!focusRequest || !surface) return
    const record = surface.querySelector<HTMLElement>(`[data-operation-record="${CSS.escape(focusRequest.id)}"]`)
    if (!record) return
    const target = record.closest<HTMLElement>('[data-canvas-group-heading]') ?? record
    target.dataset.operationLocated = ''
    if (isCanvas) {
      const bounds = target.getBoundingClientRect()
      const viewport = surface.getBoundingClientRect()
      const area = { left: viewport.left + 16, right: viewport.right - 16, top: viewport.top + 16, bottom: viewport.bottom - 48 }
      const dock = surface.parentElement?.querySelector('.ops-dock[data-tree-open]')
      const panel = dock?.querySelector('.ops-dock__tree')?.closest('.astryx-popover')
      const obstacles = [dock, panel].flatMap((element) => element ? [element.getBoundingClientRect()] : [])
      const spaces = obstacles.length ? [
        { ...area, left: Math.max(...obstacles.map((box) => box.right)) + 16 },
        { ...area, bottom: Math.min(...obstacles.map((box) => box.top)) - 12 },
        { ...area, top: Math.max(...obstacles.map((box) => box.bottom)) + 12 },
      ] : [area]
      const fit = (space: typeof area) => Math.min((space.right - space.left) / Math.max(1, bounds.width),
        (space.bottom - space.top) / Math.max(1, bounds.height))
      const available = spaces.find((space) => fit(space) >= 1)
        ?? spaces.reduce((best, space) => fit(space) > fit(best) ? space : best)
      const scale = Math.max(minZoom, getScale() * Math.min(1, fit(available)))
      const center = toWorldPoint({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 })
      updateCamera(() => ({
        x: (available.left + available.right) / 2 - viewport.left - center.x * scale,
        y: (available.top + available.bottom) / 2 - viewport.top - center.y * scale,
        scale,
      }), true)
    } else target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    return () => { delete target.dataset.operationLocated }
  }, [focusRequest, module, view])

  function revealFocusedCard(event: FocusEvent<HTMLDivElement>) {
    if (!isCanvas || !event.target.matches(':focus-visible') || !event.currentTarget.contains(event.target)) return
    const card = event.target.closest<HTMLElement>('[data-canvas-card], [data-canvas-group-heading]')
    if (card) revealCard(card, event.currentTarget)
  }

  return <div className="ops-surface" data-view={view} data-panning={panning || undefined} ref={viewport}
    role="region" aria-label={isCanvas ? '画布，双击空白新增，方向键平移，聚焦卡片时可用方向键移动卡片，Home 复位' : '工作区列表'} tabIndex={isCanvas ? 0 : undefined}
    onKeyDown={panWithKeyboard} onFocusCapture={revealFocusedCard}
    onPointerDown={startPan} onPointerMove={movePan} onPointerUp={stopPan}
    onPointerCancel={stopPan} onLostPointerCapture={stopPan}
    onPointerLeave={(event) => {
      if (!pan.current?.moved && !event.currentTarget.hasPointerCapture(event.pointerId)) stopPan(event)
    }}
    onDoubleClick={openBlankMenu}
    onClickCapture={(event) => {
      if (!skipPanClick.current || event.detail === 0) return
      event.preventDefault()
      event.stopPropagation()
    }}>
    <div className="ops-world" ref={world}>
      <CanvasContext.Provider value={isCanvas ? canvas : null}>
        {children}
      </CanvasContext.Provider>
    </div>
    {addLabel && <div className="ops-canvas-anchor" data-canvas-control
      style={addPoint ? { left: addPoint.x, top: addPoint.y } : undefined}>
      <Popover label="画布新增" isOpen={Boolean(addPoint)} onOpenChange={(open) => { if (!open) setAddPoint(null) }}
        placement="end" alignment="center" padding={1} isModal={false}
        content={<VStack gap={0.5}>
          {module === 'ops-knowledge' && <Button label="新增类型" variant="ghost" onClick={() => startCreation('type')} />}
          <Button label={addLabel} variant="ghost" onClick={() => startCreation('card')} />
        </VStack>}>
        <button type="button" tabIndex={-1} aria-label="画布新增菜单锚点" />
      </Popover>
    </div>}
    {isCanvas && <div className="ops-zoom" data-canvas-control>
      <Toolbar label="画布缩放" variant="transparent" gap={0.5} startContent={<>
        <IconButton label="缩小画布" icon={<Icon name="minus" />} variant="ghost" size="sm" isDisabled={zoomScale <= minZoom} onClick={() => zoom(1 / 1.2)} />
        <Button label={`${Math.round(zoomScale * 100)}%`} aria-label={`重置画布视图，当前缩放 ${Math.round(zoomScale * 100)}%`} variant="ghost" size="sm"
          onClick={resetCamera} />
        <IconButton label="放大画布" icon={<Icon name="plus" />} variant="ghost" size="sm" isDisabled={zoomScale >= maxZoom} onClick={() => zoom(1.2)} />
      </>} />
    </div>}
  </div>
}

export function OperationsCanvasGroup({ heading, children, listClassName, movementId, headingLabel, targetType, onConnect, onDisconnect }: {
  heading: ReactNode
  children: ReactNode
  listClassName?: string
  movementId?: string
  headingLabel?: string
  targetType?: string
  onConnect?: () => void
  onDisconnect?: (cardId: string) => void
}) {
  const getScale = useContext(CanvasContext)?.getScale
  const group = useRef<HTMLDivElement>(null)
  const headingNode = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const [paths, setPaths] = useState<{ id: string; label: string; d: string }[]>([])
  const [wireMenu, setWireMenu] = useState<{ id: string; at: Point } | null>(null)

  useLayoutEffect(() => {
    const container = group.current
    const title = headingNode.current
    const cardsRow = row.current
    if (!getScale || !container || !title || !cardsRow) return

    let cards: HTMLElement[] = []
    let needsFullMeasurement = true
    const movedCards = new Set<HTMLElement>()

    const renderConnections = () => {
      const scale = getScale()
      const bounds = container.getBoundingClientRect()
      const anchor = title.getBoundingClientRect()
      const sourceX = (anchor.right - bounds.left) / scale
      const sourceY = (anchor.top + anchor.height / 2 - bounds.top) / scale
      const updates = Array.from(needsFullMeasurement ? cards : movedCards, (card) => {
        const rect = card.getBoundingClientRect()
        const x = (rect.left + rect.width / 2 - bounds.left) / scale
        const y = (rect.top - bounds.top) / scale
        const radius = Math.min(12, Math.abs(x - sourceX), Math.abs(y - sourceY))
        const turnX = x - Math.sign(x - sourceX) * radius
        const turnY = sourceY + Math.sign(y - sourceY) * radius
        return {
          id: card.dataset.canvasCard ?? '',
          label: card.dataset.canvasLabel ?? '',
          d: `M ${sourceX} ${sourceY} H ${turnX} Q ${x} ${sourceY} ${x} ${turnY} V ${y}`,
        }
      })
      if (needsFullMeasurement) setPaths(updates)
      else {
        const byId = new Map(updates.map((path) => [path.id, path]))
        setPaths((previous) => previous.map((path) => byId.get(path.id) ?? path))
      }
      needsFullMeasurement = false
      movedCards.clear()
    }

    let frame = 0
    function schedule() {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; renderConnections() })
    }

    const layout = new ResizeObserver(() => {
      needsFullMeasurement = true
      schedule()
    })
    layout.observe(container)
    layout.observe(title)
    layout.observe(cardsRow)

    // A translated card keeps its layout size. Watch just each card's outer wrapper.
    const movement = new MutationObserver((records) => {
      if (records.some(({ type }) => type === 'childList')) watchCards()
      else records.forEach(({ target }) => { if (target instanceof HTMLElement) movedCards.add(target) })
      schedule()
    })
    const watchCards = () => {
      cards = Array.from(cardsRow.children).filter((card): card is HTMLElement =>
        card instanceof HTMLElement && card.hasAttribute('data-canvas-card'),
      )
      movement.disconnect()
      movement.observe(cardsRow, { childList: true })
      for (const card of cards) movement.observe(card, { attributeFilter: ['style', 'data-canvas-label'] })
      needsFullMeasurement = true
    }

    watchCards()
    renderConnections()
    return () => {
      layout.disconnect()
      movement.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [getScale])

  if (!getScale) return <>{heading}{listClassName ? <div className={listClassName}>{children}</div> : children}</>
  function openWireMenu(id: string, client: Point) {
    const box = group.current?.getBoundingClientRect()
    if (!box || !getScale) return
    const scale = getScale()
    setWireMenu({ id, at: { x: (client.x - box.left) / scale, y: (client.y - box.top) / scale } })
  }

  const content = <div ref={group} className="ops-canvas-group">
    <svg className="ops-canvas-group__connections" aria-hidden={onDisconnect ? undefined : true}>
      {!onDisconnect && <path d={paths.map(({ d }) => d).join(' ')} aria-hidden="true" />}
      {onDisconnect && paths.map(({ id, label, d }) => <g key={id} className="ops-canvas-group__wire">
        <path d={d} className="ops-canvas-group__wire-visible" aria-hidden="true" />
        <path d={d} data-canvas-control data-wire-id={id}
        className="ops-canvas-group__wire-hit" role="button" tabIndex={0} aria-label={`管理连线 ${label}`}
        aria-haspopup="dialog" aria-expanded={wireMenu?.id === id}
        onClick={(event) => openWireMenu(id, { x: event.clientX, y: event.clientY })}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          const point = event.currentTarget.getPointAtLength(event.currentTarget.getTotalLength() / 2)
          const matrix = event.currentTarget.getScreenCTM()
          if (matrix) openWireMenu(id, new DOMPoint(point.x, point.y).matrixTransform(matrix))
        }} />
      </g>)}
    </svg>
    {onDisconnect && <div className="ops-canvas-anchor" data-canvas-control
      style={wireMenu ? { left: wireMenu.at.x, top: wireMenu.at.y } : undefined}>
      <Popover label="连线操作" isOpen={Boolean(wireMenu)} onOpenChange={(open) => { if (!open) setWireMenu(null) }}
        isModal={false} placement="above" alignment="center" padding={1}
        content={<Button variant="ghost" label="删除连线" onClick={() => {
          if (wireMenu) onDisconnect(wireMenu.id)
          setWireMenu(null)
        }} />}>
        <button type="button" tabIndex={-1} aria-label="连线操作菜单锚点" />
      </Popover>
    </div>}
    <div ref={headingNode} className="ops-canvas-group__heading" data-canvas-group-heading={movementId || undefined}
      data-canvas-link-target={targetType}
      tabIndex={movementId ? 0 : undefined} role={movementId ? (onConnect ? 'button' : 'group') : undefined}
      aria-label={onConnect ? `连接到 ${headingLabel}` : headingLabel}
      onClick={onConnect && ((event) => {
        if (!(event.target instanceof Element)) return
        const control = event.target.closest(interactive)
        if (!control || control === event.currentTarget) onConnect()
      })}
      onKeyDown={onConnect && ((event) => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
        event.preventDefault()
        onConnect()
      })}><Card padding={2}>{heading}</Card></div>
    <div ref={row} className="ops-canvas-group__cards">{children}</div>
  </div>
  return movementId ? <OperationsCanvasCard id={movementId} isGroup>{content}</OperationsCanvasCard> : content
}

function arrowDirection(key: string): Point | null {
  switch (key) {
    case 'ArrowLeft': return { x: -1, y: 0 }
    case 'ArrowRight': return { x: 1, y: 0 }
    case 'ArrowUp': return { x: 0, y: -1 }
    case 'ArrowDown': return { x: 0, y: 1 }
    default: return null
  }
}

export function OperationsCanvasCard({ id, label, children, isGroup = false, floatingAt, onHorizontalSwipe }: {
  id: string
  label?: string
  children: ReactNode
  isGroup?: boolean
  floatingAt?: Point
  onHorizontalSwipe?: (direction: -1 | 1) => void
}) {
  const canvas = useContext(CanvasContext)
  const drag = useRef<{ pointerId: number; client: Point; start: Point; scale: number; canSwipe: boolean; gesture?: 'drag' | 'swipe' } | null>(null)
  const suppressClick = useRef(false)
  const dragFrame = useRef(0)
  const nextPoint = useRef(origin)
  const [moving, setMoving] = useState(false)
  useEffect(() => () => cancelAnimationFrame(dragFrame.current), [])
  const position = canvas?.positions[id] ?? floatingAt ?? origin
  if (!canvas) return children

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!canvas || !event.isPrimary || event.button !== 0 || !(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return
    suppressClick.current = false
    if (isGroup && !event.target.closest('[data-canvas-group-heading]')) return
    if (event.target.closest('[data-canvas-control]')) return
    const control = event.target.closest(interactive)
    if (control && !control.hasAttribute('data-canvas-drag-surface')) return
    drag.current = {
      pointerId: event.pointerId, client: { x: event.clientX, y: event.clientY }, start: position, scale: canvas.getScale(),
      canSwipe: Boolean(onHorizontalSwipe && event.target.closest('[data-gallery-swipe]')),
    }
    event.target.setPointerCapture(event.pointerId)
  }

  function eventPosition(event: PointerEvent<HTMLDivElement>, start: NonNullable<typeof drag.current>) {
    return {
      x: Math.round(start.start.x + (event.clientX - start.client.x) / start.scale),
      y: Math.round(start.start.y + (event.clientY - start.client.y) / start.scale),
    }
  }

  function translate({ x, y }: Point) {
    return `translate(${x}px, ${y}px)`
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start || start.pointerId !== event.pointerId) return
    if (!start.gesture) {
      const x = event.clientX - start.client.x
      const y = event.clientY - start.client.y
      if (Math.hypot(x, y) < 5) return
      start.gesture = start.canSwipe && Math.abs(x) > Math.abs(y) * 1.4 ? 'swipe' : 'drag'
      if (start.gesture === 'drag') setMoving(true)
    }
    if (start.gesture === 'swipe') return
    nextPoint.current = eventPosition(event, start)
    if (dragFrame.current) return
    const card = event.currentTarget
    dragFrame.current = requestAnimationFrame(() => {
      dragFrame.current = 0
      card.style.transform = translate(nextPoint.current)
    })
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start || start.pointerId !== event.pointerId) return
    drag.current = null
    if (!start.gesture) return
    suppressClick.current = true
    if (start.gesture === 'swipe') {
      const delta = event.clientX - start.client.x
      if (event.type === 'pointerup' && Math.abs(delta) >= 22) onHorizontalSwipe?.(delta < 0 ? 1 : -1)
      return
    }
    cancelAnimationFrame(dragFrame.current)
    dragFrame.current = 0
    const next = event.type === 'pointerup' ? eventPosition(event, start) : position
    event.currentTarget.style.transform = translate(next)
    setMoving(false)
    if (event.type === 'pointerup') canvas?.savePosition(id, next)
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    const target = isGroup ? '[data-canvas-group-heading]' : '.astryx-clickable-card > :first-child'
    if (event.target !== event.currentTarget.querySelector(target)) return
    if (event.key === 'Home') {
      event.preventDefault()
      canvas?.savePosition(id, null)
      return
    }
    const direction = arrowDirection(event.key)
    if (!direction) return
    event.preventDefault()
    const step = event.shiftKey ? 48 : 12
    canvas?.savePosition(id, { x: position.x + step * direction.x, y: position.y + step * direction.y })
  }

  return <div className={isGroup ? 'ops-movable-group' : 'ops-movable-card'}
    data-canvas-card={isGroup ? undefined : id} data-canvas-label={label} data-canvas-group={isGroup ? id : undefined}
    data-floating={Boolean(floatingAt) || undefined} data-moving={moving || undefined}
    data-positioned={Boolean(canvas.positions[id]) || undefined}
    style={{ transform: translate(position) }}
    onPointerDownCapture={startDrag} onPointerMove={moveDrag} onPointerUp={finishDrag}
    onPointerCancel={finishDrag} onLostPointerCapture={finishDrag}
    onClickCapture={(event) => {
      if (!suppressClick.current || event.detail === 0) return
      suppressClick.current = false
      event.preventDefault()
      event.stopPropagation()
    }}
    onKeyDown={moveWithKeyboard}>
    <CardMovementContext.Provider value={moving}>{children}</CardMovementContext.Provider>
  </div>
}
