import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Popover } from '@astryxdesign/core/Popover'
import { useToast } from '@astryxdesign/core/Toast'
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  chooseAttachmentDestination, getAttachmentDestinationName, pickFilesToMove, supportsAttachmentMoves, supportsDirectFileSelection,
} from '../lib/localFiles'
import AttachmentPicker, { pastedAttachmentFiles } from './AttachmentPicker'
import Icon from './Icon'

export type ProductCellChange = { slot: number; file: File | null }
type PendingImage = { file: File; url: string }

interface Props {
  areaRef: RefObject<HTMLDivElement | null>
  sources: ReadonlyMap<number, string>
  title: string
  pageStart: number
  pageSize: number
  gridSize: number
  pagination: ReactNode
  onClose: () => void
  onSave: (changes: ProductCellChange[]) => Promise<string[]>
}

export default function ProductGridImageEditor({ areaRef, sources, title, pageStart, pageSize, gridSize, pagination, onClose, onSave }: Props) {
  const queued = useRef(new Map<number, PendingImage | null>())
  const [pending, setPending] = useState<ReadonlyMap<number, PendingImage | null>>(queued.current)
  const [destination, setDestination] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [fallback, setFallback] = useState<{ slot: number; current: HTMLButtonElement } | null>(null)
  const active = useRef(true)
  const toast = useToast()
  const busy = saving || choosing
  const canChoose = supportsAttachmentMoves()

  useEffect(() => {
    active.current = true
    const refresh = () => {
      void getAttachmentDestinationName().then((name) => {
        if (active.current) setDestination(name)
      }).catch(() => undefined)
    }
    refresh()
    window.addEventListener('attachment-destination-change', refresh)
    return () => {
      active.current = false
      window.removeEventListener('attachment-destination-change', refresh)
      queued.current.forEach((image) => { if (image) URL.revokeObjectURL(image.url) })
    }
  }, [])

  function removeImage(slot: number, cell: HTMLElement | null) {
    const previous = queued.current.get(slot)
    if (previous) URL.revokeObjectURL(previous.url)
    const next = new Map(queued.current)
    if (sources.has(slot)) next.set(slot, null)
    else next.delete(slot)
    queued.current = next
    setPending(next)
    setError('')
    cell?.querySelector('button')?.focus({ preventScroll: true })
  }

  const queueFile = useCallback((slot: number, files: File[]) => {
    if (!active.current) return
    if (files.length !== 1 || !files[0].type.startsWith('image/') || !files[0].size) {
      setError('每个格子可添加一张图片')
      return
    }
    const file = files[0]
    const url = URL.createObjectURL(file)
    const previous = queued.current.get(slot)
    if (previous) URL.revokeObjectURL(previous.url)
    queued.current = new Map(queued.current).set(slot, { file, url })
    setPending(queued.current)
    setError('')
    setFallback(null)
  }, [])

  useEffect(() => {
    if (busy || fallback !== null) return
    function pasteIntoHoveredCell(event: globalThis.ClipboardEvent) {
      if (event.defaultPrevented || !event.clipboardData
        || (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable], dialog[open]'))) return
      const hovered = document.querySelector<HTMLElement>('.ops-gallery__cell[data-image-slot]:hover')
      const focused = event.target instanceof Element && event.target.matches(':focus-visible')
        ? event.target.closest<HTMLElement>('[data-image-slot]') : null
      const cell = hovered ?? focused
      if (!cell || !areaRef.current?.contains(cell)) return
      const files = pastedAttachmentFiles(event.clipboardData)
      if (!files.length) return
      event.preventDefault()
      queueFile(Number(cell.dataset.imageSlot), files)
    }
    document.addEventListener('paste', pasteIntoHoveredCell)
    return () => document.removeEventListener('paste', pasteIntoHoveredCell)
  }, [areaRef, busy, fallback, queueFile])

  async function chooseFile(slot: number, button: HTMLButtonElement) {
    if (!canChoose) {
      setError('请使用支持文件移动的浏览器，或选中格子后粘贴图片')
      return
    }
    if (!supportsDirectFileSelection()) {
      setFallback({ slot, current: button })
      return
    }
    setChoosing(true)
    setError('')
    try {
      queueFile(slot, await pickFilesToMove(false))
    } catch (cause) {
      if (active.current && !(cause instanceof DOMException && cause.name === 'AbortError')) setError('无法读取所选图片')
    } finally { if (active.current) setChoosing(false) }
  }

  async function chooseDestination() {
    setChoosing(true)
    setError('')
    try {
      const name = await chooseAttachmentDestination()
      if (active.current) setDestination(name)
    } catch (cause) {
      if (active.current && !(cause instanceof DOMException && cause.name === 'AbortError')) setError('无法授权存放位置')
    } finally { if (active.current) setChoosing(false) }
  }

  async function save() {
    const changes = [...queued.current].map(([slot, image]) => ({ slot, file: image?.file ?? null }))
    if (!changes.length) return
    setSaving(true)
    setError('')
    try {
      const retained = await onSave(changes)
      if (retained.length) toast({
        type: 'info', body: '附件已保存，源文件仍在原位置：' + retained.join('、'), isAutoHide: false,
      })
      onClose()
    } catch (cause) {
      if (active.current) setError(cause instanceof Error && cause.name !== 'AbortError' ? cause.message : '未完成图片保存，请重试')
    } finally { if (active.current) setSaving(false) }
  }

  return <>
    <div className="ops-gallery__actions ops-gallery__editor-actions" data-canvas-control>
      <Card padding={1}>
        <div className="ops-gallery__buttons" role="group" aria-label={`${title} 图片编辑`}>
          {canChoose && <Button label={destination || '选择存放位置'} aria-label="选择存放位置" variant="ghost" size="sm"
            isDisabled={busy} onClick={() => void chooseDestination()} />}
          <Button label="取消" variant="ghost" size="sm" isDisabled={busy} onClick={onClose} />
          <Button label="保存图片" variant="primary" size="sm" isDisabled={!pending.size || choosing} clickAction={save} />
        </div>
      </Card>
    </div>
    <div ref={areaRef} className="ops-gallery__square" data-editing data-canvas-control
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || busy || fallback !== null) return
        event.stopPropagation()
        onClose()
      }}>
      <Card padding={0} className="ops-gallery__card">
        <div className="ops-gallery__cells" data-grid-size={gridSize}>
          {Array.from({ length: pageSize }, (_, index) => {
            const slot = pageStart + index
            const image = pending.has(slot) ? pending.get(slot)?.url : sources.get(slot)
            return <div key={slot} className="ops-gallery__cell ops-gallery__cell--editable" data-image-slot={slot}>
              <IconButton className="ops-gallery__cell-button" variant="ghost" size="sm"
                label={`${image ? '替换' : '添加'}第 ${slot + 1} 格图片`} aria-description="光标停在格子时可粘贴图片"
                icon={image ? <img src={image} alt="" loading="lazy" decoding="async" draggable={false} /> : <Icon name="plus" size={16} />}
                isDisabled={busy} onClick={(event) => void chooseFile(slot, event.currentTarget)} />
              {image && <IconButton className="ops-gallery__cell-remove" variant="secondary" size="sm"
                label={`删除第 ${slot + 1} 格图片`} icon={<Icon name="trash" size={13} />}
                isDisabled={busy} onClick={(event) => removeImage(slot, event.currentTarget.parentElement)} />}
            </div>
          })}
        </div>
      </Card>
      {pagination}
      {error && <div className="ops-gallery__error"><Banner status="error" title={error} /></div>}
      {fallback !== null && <Popover anchorRef={fallback} label={`第 ${fallback.slot + 1} 格图片`} placement="below" isModal={false} isOpen
        onOpenChange={(open) => { if (!open) setFallback(null) }}
        content={<AttachmentPicker label="添加图片" accept="image/*" single onFiles={(files) => queueFile(fallback.slot, files)} />} />}
    </div>
  </>
}
