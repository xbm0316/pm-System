import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { HStack, Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { useLayoutEffect, useRef, type ReactNode } from 'react'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  width?: number | string
  purpose?: 'form' | 'info'
  className?: string
  actions?: ReactNode
  center?: { x: number; y: number }
}

export default function WorkspaceDialog({ title, onClose, children, width = 480, purpose = 'form', className, actions, center }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || !center) return
    const { x, y } = center
    function align() {
      if (!dialog) return
      const width = dialog.offsetWidth
      const height = dialog.offsetHeight
      if (!width || !height) return
      dialog.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, x - width / 2))}px`
      dialog.style.top = `${Math.max(8, Math.min(window.innerHeight - height - 8, y - height / 2))}px`
    }
    const resize = new ResizeObserver(align)
    resize.observe(dialog)
    window.addEventListener('resize', align)
    align()
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', align)
      dialog.style.removeProperty('left')
      dialog.style.removeProperty('top')
    }
  }, [center])
  const onOpenChange = (open: boolean) => { if (!open) onClose() }
  const header = <DialogHeader title={title} onOpenChange={onOpenChange} />
  const content = <LayoutContent label={title} className="app-dialog-content">{children}</LayoutContent>
  return (
    <Dialog ref={dialogRef} isOpen onOpenChange={onOpenChange} purpose={purpose} width={width} maxHeight="90dvh" className={className}
      position={center ? { start: 0, top: 0 } : undefined}>
      {actions ? <Layout
        header={header}
        content={content}
        footer={<LayoutFooter hasDivider><HStack gap={2} hAlign="end" wrap="wrap">{actions}</HStack></LayoutFooter>}
      /> : <>{header}{content}</>}
    </Dialog>
  )
}

export function WorkspaceDialogActions({ children }: { children: ReactNode }) {
  return (
    <LayoutFooter className="app-dialog-actions" padding={0} hasDivider>
      <HStack gap={2} hAlign="end" wrap="wrap">{children}</HStack>
    </LayoutFooter>
  )
}

export function WorkspaceOverlay({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return <Dialog isOpen aria-label={label} onOpenChange={(open) => { if (!open) onClose() }} purpose="info"
    width="max-content" maxHeight="96dvh" padding={0} className="app-dialog-surface">
    {children}
  </Dialog>
}
