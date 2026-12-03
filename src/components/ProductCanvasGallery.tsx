import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { ClickableCard } from '@astryxdesign/core/ClickableCard'
import { Icon as AstryxIcon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Selector } from '@astryxdesign/core/Selector'
import { Text, Heading } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import Icon from './Icon'
import { OperationsCanvasCard } from './OperationsCanvas'
import ProductGridImageEditor, { type ProductCellChange } from './ProductGridImageEditor'

const gridSizes = [
  { value: '2', label: '2×2' },
  { value: '3', label: '3×3' },
  { value: '4', label: '4×4' },
]
export type ProductGridSize = 2 | 3 | 4
export type ProductGridAspect = '1:1' | '16:9'
export type ProductGridShape = { size: ProductGridSize; aspect: ProductGridAspect }
const gridAspects = [{ value: '1:1', label: '1:1' }, { value: '16:9', label: '16:9' }]

interface Props {
  id: string
  title: string
  sources: string[]
  slots?: number[]
  size: ProductGridSize
  aspect: ProductGridAspect
  selected: boolean
  onSelect: (id: string) => void
  onEdit: (id: string, grid: HTMLElement) => void
  onDelete: (id: string, title: string) => void
  onRename: (id: string, title: string) => Promise<void>
  onResizeGrid: (id: string, shape: ProductGridShape) => Promise<void>
  onSaveImages: (id: string, changes: ProductCellChange[]) => Promise<string[]>
}

export default memo(function ProductCanvasGallery({
  id, title, sources, slots, size: gridSize, aspect: gridAspect, selected, onSelect, onEdit, onDelete, onRename, onResizeGrid, onSaveImages,
}: Props) {
  const toast = useToast()
  const square = useRef<HTMLDivElement>(null)
  const actions = useRef<HTMLDivElement>(null)
  const titleButton = useRef<HTMLButtonElement>(null)
  const savingTitle = useRef(false)
  const resizeFrom = useRef<{ width: number; height: number } | null>(null)
  const resizeAnimations = useRef<Animation[]>([])
  const [draftTitle, setDraftTitle] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [firstSlot, setFirstSlot] = useState(0)
  const [editing, setEditing] = useState(false)
  const [savingShape, setSavingShape] = useState(false)
  const images = useMemo(() => sources.filter(Boolean), [sources])
  const { sourcesBySlot, occupiedSlots } = useMemo(() => {
    const sourcesBySlot = new Map<number, string>()
    let occupiedSlots = 0
    sources.forEach((source, index) => {
      if (!source) return
      const slot = slots?.[index] ?? index
      sourcesBySlot.set(slot, source)
      occupiedSlots = Math.max(occupiedSlots, slot + 1)
    })
    return { sourcesBySlot, occupiedSlots }
  }, [sources, slots])
  const pageSize = gridSize * gridSize
  const pageCount = Math.max(1, Math.ceil(occupiedSlots / pageSize))
  const visiblePage = Math.min(Math.floor(firstSlot / pageSize), pageCount - 1)
  const pageStart = visiblePage * pageSize

  const flipPage = useCallback((direction: -1 | 1) => {
    setFirstSlot((current) => {
      const page = Math.min(Math.floor(current / pageSize), pageCount - 1)
      return Math.max(0, Math.min(pageCount - 1, page + direction)) * pageSize
    })
  }, [pageCount, pageSize])

  useEffect(() => {
    const area = square.current
    if (!area || pageCount < 2) return
    let distance = 0
    let lastEvent = 0
    let paged = false
    function onWheel(event: WheelEvent) {
      const horizontal = event.shiftKey ? (event.deltaX || event.deltaY) : event.deltaX
      if (event.ctrlKey || event.metaKey || !horizontal || (!event.shiftKey && Math.abs(horizontal) < Math.abs(event.deltaY))) return
      event.preventDefault()
      event.stopPropagation()
      if (event.timeStamp - lastEvent > 160) {
        distance = 0
        paged = false
      }
      lastEvent = event.timeStamp
      if (paged) return
      distance += horizontal * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1)
      if (Math.abs(distance) >= 32) {
        paged = true
        flipPage(distance > 0 ? 1 : -1)
      }
    }
    area.addEventListener('wheel', onWheel, { passive: false })
    return () => area.removeEventListener('wheel', onWheel)
  }, [flipPage, pageCount, editing])

  useEffect(() => () => resizeAnimations.current.forEach((animation) => animation.cancel()), [])

  useLayoutEffect(() => {
    const area = square.current
    const previous = resizeFrom.current
    resizeFrom.current = null
    if (!area || !previous) return
    const width = area.offsetWidth
    const height = area.offsetHeight
    if (!width || !height || (width === previous.width && height === previous.height)) return

    const card = area.closest('[data-canvas-card]')
    const surface = card?.closest('.ops-surface')?.getBoundingClientRect()
    const delta = previous.width - width
    const neighbors: Element[] = []
    if (surface && delta) {
      const screenDelta = Math.abs(area.getBoundingClientRect().width / width * delta)
      for (let sibling = card?.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
        const bounds = sibling.getBoundingClientRect()
        if (bounds.left < surface.right + screenDelta && bounds.right > surface.left - screenDelta
          && bounds.top < surface.bottom && bounds.bottom > surface.top) neighbors.push(sibling)
      }
    }
    const tokens = getComputedStyle(area)
    const durationToken = tokens.getPropertyValue('--duration-fast').trim()
    const duration = (Number.parseFloat(durationToken) || 0.16) * (durationToken.endsWith('ms') ? 1 : 1000)
    const timing = { duration, easing: tokens.getPropertyValue('--ease-standard').trim() || 'ease-out', id: 'product-grid-resize' }
    // Reveal only the new area, keeping the reused image tiles at their rendered size.
    const gallery = area.querySelector('.ops-gallery__card')
    const right = Math.max(0, width - previous.width)
    const bottom = Math.max(0, height - previous.height)
    const radius = tokens.getPropertyValue('--radius-container').trim() || '0px'
    const animations: Animation[] = []
    if (gallery && (right || bottom)) animations.push(gallery.animate([
      { clipPath: `inset(0 ${right}px ${bottom}px 0 round ${radius})` },
      { clipPath: `inset(0 0 0 0 round ${radius})` },
    ], timing))
    if (delta && actions.current) {
      animations.push(actions.current.animate([{ translate: `${delta / 2}px` }, { translate: '0' }], timing))
    }
    for (const neighbor of neighbors) {
      animations.push(neighbor.animate([{ translate: `${delta}px` }, { translate: '0' }], timing))
    }
    resizeAnimations.current = animations
    void Promise.allSettled(animations.map(({ finished }) => finished)).then(() => {
      if (resizeAnimations.current === animations) resizeAnimations.current = []
    })
  }, [gridSize, gridAspect])

  async function changeShape(shape: ProductGridShape) {
    if (savingShape || (shape.size === gridSize && shape.aspect === gridAspect)) return
    resizeAnimations.current.forEach((animation) => animation.cancel())
    const area = square.current
    if (area && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      resizeFrom.current = { width: area.offsetWidth, height: area.offsetHeight }
    }
    setSavingShape(true)
    try { await onResizeGrid(id, shape) }
    catch { resizeFrom.current = null }
    finally { setSavingShape(false) }
  }

  function editImages(focusCell = false) {
    onSelect(id)
    setEditing(true)
    if (focusCell) requestAnimationFrame(() => square.current?.querySelector<HTMLButtonElement>('[data-image-slot] button')?.focus({ preventScroll: true }))
  }

  function closeImageEditor() {
    setEditing(false)
    if (document.activeElement?.matches(':focus-visible')) {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) square.current?.querySelector('button')?.focus({ preventScroll: true })
      })
    }
  }

  function closeTitle(restoreFocus: boolean) {
    setDraftTitle(null)
    if (restoreFocus) requestAnimationFrame(() => {
      if (document.activeElement === document.body) titleButton.current?.focus({ preventScroll: true })
    })
  }

  async function saveTitle(restoreFocus: boolean) {
    if (draftTitle === null || savingTitle.current) return
    const name = draftTitle.trim()
    if (!name || name === title) {
      closeTitle(restoreFocus)
      return
    }
    savingTitle.current = true
    setRenaming(true)
    try {
      await onRename(id, name)
      closeTitle(restoreFocus)
    } catch { /* The workspace shows synchronization errors and the title stays editable. */ }
    finally {
      savingTitle.current = false
      setRenaming(false)
    }
  }

  async function copyImages() {
    try {
      const clipboard = navigator.clipboard
      if (!clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('浏览器暂不支持复制图片')
      const payload = import('../lib/copyProductImages').then(({ prepareProductImageClipboard }) => prepareProductImageClipboard(images, gridSize))
      await clipboard.write([new ClipboardItem({
        'text/html': payload.then(({ html }) => html),
        'image/png': payload.then(({ png }) => png),
      })])
    } catch (error) {
      toast({ type: 'error', body: error instanceof Error && error.name !== 'NotAllowedError' ? error.message : '无法复制图片，请检查浏览器剪贴板权限', isAutoHide: true, uniqueID: 'product-image-copy' })
    }
  }

  const pagination = pageCount > 1 && <div className="ops-gallery__pagination" data-canvas-control>
    <IconButton label="上一页图片" variant="ghost" size="sm" icon={<Icon name="chevronLeft" size={14} />} isDisabled={visiblePage === 0} onClick={() => flipPage(-1)} />
    <Text type="supporting" hasTabularNumbers aria-live="polite">{visiblePage + 1} / {pageCount}</Text>
    <IconButton label="下一页图片" variant="ghost" size="sm" icon={<Icon name="chevronRight" size={14} />} isDisabled={visiblePage + 1 === pageCount} onClick={() => flipPage(1)} />
  </div>

  return <OperationsCanvasCard id={`product:${id}`} label={title} onHorizontalSwipe={!editing && pageCount > 1 ? flipPage : undefined}>
    <div className="ops-gallery" style={{ '--ops-gallery-columns': gridSize, '--ops-gallery-ratio': gridAspect === '16:9' ? 16 / 9 : 1 } as CSSProperties} data-operation-record={`product:${id}`}>
      <div className="ops-gallery__title">
        {draftTitle === null ? <Heading level={4} accessibilityLevel={2}>
          <Button ref={titleButton} variant="ghost" size="sm" label={title} aria-label={`修改标题 ${title}`}
            data-canvas-drag-surface onClick={() => setDraftTitle(title)} />
        </Heading> : <div data-canvas-inline-edit>
          <TextInput label="商品标题" isLabelHidden value={draftTitle} onChange={setDraftTitle} width="100%" size="sm" hasAutoFocus
            controlClassName="ops-gallery__rename-control" isReadOnly={renaming}
            onEnter={() => void saveTitle(true)} onBlur={() => void saveTitle(false)} onKeyDown={(event) => {
              if (event.key !== 'Escape' || event.nativeEvent.isComposing || savingTitle.current) return
              event.stopPropagation()
              closeTitle(true)
            }} />
        </div>}
      </div>
      {selected && !editing && <div ref={actions} className="ops-gallery__actions" data-canvas-control>
        <Card padding={1}>
          <div className="ops-gallery__buttons" role="group" aria-label={`${title} 操作`}>
            <IconButton label="详情" icon={<Icon name="doc" />} size="sm" variant="ghost" onClick={() => { if (square.current) onEdit(id, square.current) }} />
            <IconButton label="复制全部图片" icon={<AstryxIcon icon="copy" />} size="sm" variant="ghost" clickAction={copyImages} isDisabled={!images.length} />
            <IconButton label="删除商品" icon={<Icon name="trash" size={14} />} size="sm" variant="ghost" onClick={() => onDelete(id, title)} />
            <Selector label="网格大小" isLabelHidden width={78} size="sm" value={String(gridSize)} options={gridSizes}
              isDisabled={savingShape} onChange={(value) => void changeShape({ size: Number(value) as ProductGridSize, aspect: gridAspect })} />
            <Selector label="图片比例" isLabelHidden width={78} size="sm" value={gridAspect} options={gridAspects}
              isDisabled={savingShape} onChange={(value) => void changeShape({ size: gridSize, aspect: value === '16:9' ? '16:9' : '1:1' })} />
          </div>
        </Card>
      </div>}
      {editing ? <ProductGridImageEditor areaRef={square} sources={sourcesBySlot} title={title} pageStart={pageStart}
        pageSize={pageSize} gridSize={gridSize} pagination={pagination} onClose={closeImageEditor}
        onSave={(files) => onSaveImages(id, files)} />
        : <div ref={square} className="ops-gallery__square" data-selected={selected || undefined} data-gallery-swipe={pageCount > 1 || undefined}>
        <ClickableCard className="ops-gallery__card" padding={0} label={`选择商品 ${title}`} aria-keyshortcuts="F2"
          onClick={() => onSelect(id)} onDoubleClick={() => editImages()} onKeyDown={(event) => {
            if (event.key !== 'F2' || event.target !== event.currentTarget.querySelector('button')) return
            event.preventDefault()
            editImages(true)
          }}>
          <div className="ops-gallery__cells" data-grid-size={gridSize}>
            {Array.from({ length: pageSize }, (_, index) => {
              const imageIndex = pageStart + index
              const src = sourcesBySlot.get(imageIndex)
              return <div className="ops-gallery__cell" key={imageIndex}>
                {src ? <img src={src} alt={`${title} · 图片 ${imageIndex + 1}`} loading="lazy" decoding="async" draggable={false} />
                  : <Icon name="plus" size={16} />}
              </div>
            })}
          </div>
        </ClickableCard>
        {pagination}
      </div>}
    </div>
  </OperationsCanvasCard>
})
