import { Button } from '@astryxdesign/core/Button'
import { useHoverCard } from '@astryxdesign/core/HoverCard'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Popover } from '@astryxdesign/core/Popover'
import { Heading } from '@astryxdesign/core/Text'
import { TreeList, type TreeListItemData } from '@astryxdesign/core/TreeList'
import { IconButton } from '@astryxdesign/core/IconButton'
import { VStack } from '@astryxdesign/core/Layout'
import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from './Icon'

const operationsSections = [
  { key: 'ops-knowledge', label: '资料库', icon: 'folder', action: '新增资料' },
  { key: 'ops-products', label: '选品库', icon: 'box', action: '新增选品' },
  { key: 'ops-ads', label: '投流库', icon: 'trend', action: '新增投流数据' },
  { key: 'todos', label: '待办事项', icon: 'list', action: '新增待办事项' },
] as const

const productSections = [
  { key: 'req', label: '需求池', icon: 'doc', action: '新增需求' },
  { key: 'comp', label: '竞品分析', icon: 'trend', action: '新增竞品' },
  operationsSections[3],
] as const

export default function OperationsDock({ active, getTreeItems, onNavigate, onCreate, productManager = false }: {
  active: string
  getTreeItems: () => TreeListItemData[]
  onNavigate: (key: string) => void
  onCreate: (key: string) => void
  productManager?: boolean
}) {
  const sections = productManager ? productSections : operationsSections
  const [treeModule, setTreeModule] = useState<string | null>(null)
  const dock = useRef<HTMLElement>(null)
  const treePanel = useRef<HTMLDivElement>(null)
  const treeOpen = treeModule === active
  const treeItems = treeOpen ? getTreeItems() : []
  const treeLabel = sections.find(({ key }) => key === active)?.label ?? ''
  const [menuOpen, setMenuOpen] = useState<boolean>()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useHoverCard({
    label: productManager ? '新增产品记录' : '新增运营记录', placement: 'end', alignment: 'start', delay: 110,
    focusTrigger: 'never', touchTrigger: 'tap',
    isOpen: menuOpen, onHide: () => setMenuOpen((current) => current === true ? false : current),
  })
  const attachTrigger = useCallback((element: HTMLButtonElement | null) => {
    trigger.current = element
    menu.ref(element)
  }, [menu.ref])

  useEffect(() => {
    if (menuOpen !== true) return
    function outside(event: PointerEvent) {
      if (!(event.target instanceof Node) || trigger.current?.contains(event.target)
        || document.getElementById(menu.id)?.contains(event.target)) return
      setMenuOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [menu.id, menuOpen])

  useEffect(() => {
    if (!treeOpen) return
    function closeOutside(event: PointerEvent) {
      if (!(event.target instanceof Node) || dock.current?.contains(event.target) || treePanel.current?.contains(event.target)) return
      setTreeModule(null)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [treeOpen])

  function closeMenu() {
    setMenuOpen((current) => current === true ? false : undefined)
    menu.hide()
  }

  return <nav ref={dock} className="ops-dock" aria-label={productManager ? '产品经理模块' : '运营模块'} data-tree-open={treeOpen || undefined}>
    <IconButton label="新增" icon={<Icon name="plus" size={21} />} className="ops-dock__add" variant="primary" size="md"
      ref={attachTrigger} aria-haspopup="dialog" aria-expanded={menu.isOpen}
      aria-controls={menu.isOpen ? menu.id : undefined}
      onPointerEnter={(event) => {
        if (menuOpen !== false) return
        setMenuOpen(undefined)
        if (event.pointerType === 'mouse') menu.show()
      }}
      onClick={(event) => {
        setTreeModule(null)
        if (event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'touch' && menuOpen === undefined) return
        if (menuOpen === true) closeMenu()
        else { setMenuOpen(true); menu.show() }
      }} />
    {menu.renderHoverCard(<VStack gap={0.5} align="stretch">
      {sections.map(({ key, icon, action }) => <Button key={key} label={action} variant="ghost" width="100%"
        className="ops-dock__action" icon={<Icon name={icon} />}
        onClick={() => { closeMenu(); setTreeModule(null); onCreate(key) }} />)}
    </VStack>)}
    {sections.map(({ key, label, icon }) => <IconButton key={key} label={label}
      icon={<Icon name={icon} size={18} />} className="ops-dock__section"
      variant={key === active ? 'secondary' : 'ghost'} size="sm" aria-current={key === active ? 'page' : undefined}
      aria-haspopup={key === active ? 'dialog' : undefined} aria-expanded={key === active ? treeOpen : undefined}
      onClick={() => {
        closeMenu()
        if (key === active) setTreeModule(treeOpen ? null : key)
        else {
          setTreeModule(null)
          onNavigate(key)
        }
      }} />)}
    <div className="ops-canvas-anchor ops-dock__tree-anchor">
      <Popover label={`${treeLabel}目录`} placement="end" alignment="center" padding={2} className="ops-dock__tree-panel"
        width="var(--ops-tree-width)" isModal={false} isOpen={treeOpen} hasLightDismiss={false}
        onOpenChange={(open) => { if (!open) setTreeModule(null) }}
        content={<div className="ops-dock__tree" ref={treePanel}>
          {treeOpen && (treeItems.length > 0 ? <TreeList key={active} density="compact"
            header={<Heading level={4}>{treeLabel}</Heading>}
            items={treeItems} /> : <EmptyState isCompact title={`${treeLabel}暂无记录`} />)}
        </div>}>
        <button type="button" tabIndex={-1} aria-label="模块目录锚点" />
      </Popover>
    </div>
  </nav>
}
