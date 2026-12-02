import { Banner } from '@astryxdesign/core/Banner'
import { Heading } from '@astryxdesign/core/Text'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { useAttachmentDraft } from '../lib/useAttachmentDraft'
import ConfirmDataDeletion from './ConfirmDataDeletion'
import AttachmentPicker from './AttachmentPicker'
import { ClickableCard } from '@astryxdesign/core/ClickableCard'
import { WorkspaceOverlay } from './WorkspaceDialog'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useEffect, useMemo, useState } from 'react'
import Icon from './Icon'
import { type Competitor, uid } from '../lib/store'
import { deleteLocalFile } from '../lib/localFiles'
import FileAttachmentList from './FileAttachmentList'
import { OperationsCanvasCard, type OperationsView } from './OperationsCanvas'

interface Props {
  spaceId: string
  competitors: Competitor[]
  onAdd: (c: Competitor) => Promise<void>
  onUpdate: (id: string, patch: Partial<Competitor>) => Promise<void>
  onDelete: (id: string) => Promise<void>
  view: OperationsView
  createRequested: boolean
  onCreateHandled: () => void
  searchQuery?: string
}

export default function CompAnalysis({ spaceId, competitors, onAdd, onUpdate, onDelete, view, createRequested, onCreateHandled, searchQuery = '' }: Props) {
  const [draft, setDraft] = useState<Competitor | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Competitor | null>(null)
  const attachmentDraft = useAttachmentDraft({ single: true, maxFiles: 1 })
  const selectedImage = attachmentDraft.files[0]
  const [previewUrl, setPreviewUrl] = useState('')
  const saving = attachmentDraft.saving
  useEffect(() => {
    if (!createRequested) return
    openEditor()
    onCreateHandled()
  }, [createRequested, onCreateHandled])
  useEffect(() => {
    if (!selectedImage) { setPreviewUrl(''); return }
    const url = URL.createObjectURL(selectedImage)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [selectedImage])
  const query = searchQuery.trim().toLocaleLowerCase()
  const list = useMemo(() => competitors.filter((c) => c.spaceId === spaceId)
    .filter((c) => !query || [c.name, c.url, c.description].filter(Boolean).join(' ').toLocaleLowerCase().includes(query))
    .sort((a, b) => b.createdAt - a.createdAt), [competitors, query, spaceId])

  function openEditor(item?: Competitor) {
    attachmentDraft.reset()
    setDraft(item ? { ...item } : { id: uid(), spaceId, name: '', url: '', createdAt: Date.now() })
  }

  function closeEditor() {
    if (saving) return
    attachmentDraft.reset()
    setDraft(null)
  }

  async function submit() {
    const item = draft
    if (!item || !item.name.trim()) return
    const saved = await attachmentDraft.save({
      spaceId, entityType: 'competitor', entityId: item.id, pathSegments: ['竞品分析', item.name.trim(), '竞品图片'],
    }, async ([uploaded]) => {
      const next = { ...item, name: item.name.trim(), url: item.url.trim(), image: uploaded ?? item.image }
      if (competitors.some((competitor) => competitor.id === item.id)) await onUpdate(item.id, next)
      else await onAdd(next)
    })
    if (!saved) return
    if (selectedImage && item.image?.fileId) void deleteLocalFile(item.image.fileId).catch(console.warn)
    setDraft(null)
  }

  const isCanvas = view === 'canvas'
  return <div className={isCanvas ? 'ops-records' : 'req-pool-page competitor-page'}>
    {!isCanvas && <div className="req-pool-toolbar competitor-toolbar"><div className="req-pool-toolbar__title">竞品分析</div><Button label="新增竞品" variant="primary" icon={<Icon name="plus" size={14} />} type="button" onClick={() => openEditor()} /></div>}
    {!list.length ? <EmptyState isCompact title={query ? '没有匹配的竞品' : '暂无竞品'}
      description={!query && isCanvas ? '双击画布空白处即可新增竞品。' : undefined} /> :
      <div className={isCanvas ? 'ops-competitor-canvas' : 'comp-grid'}>
        {list.map((item) => <OperationsCanvasCard key={item.id} id={`competitor:${item.id}`} label={item.name}>
          <ClickableCard label={`编辑竞品 ${item.name}`} padding={0} className="comp-card"
            data-operation-record={`competitor:${item.id}`} onClick={() => openEditor(item)}>
            <div className="comp-card__image">{item.image?.url
              ? <img src={item.image.url} alt={`${item.name} 图片`} loading="lazy" decoding="async" draggable={false} />
              : <><Icon name="image" size={24} /><span>暂无图片</span></>}</div>
            <div className="comp-card__body">
              <div className="comp-card__name">{item.name}</div>
              {item.url ? <a className="comp-card__url" href={item.url} target="_blank" rel="noreferrer">{item.url}</a> : <div className="comp-card__url">未填写链接</div>}
              {item.image && <FileAttachmentList files={[item.image]} compact />}
            </div>
            <div className="comp-card__actions">
              <IconButton label="编辑竞品" variant="ghost" size="sm" icon={<Icon name="edit" size={13} />} onClick={() => openEditor(item)} />
              <IconButton label="删除竞品" variant="ghost" size="sm" icon={<Icon name="trash" size={13} />} onClick={() => setDeleteTarget(item)} />
            </div>
          </ClickableCard>
        </OperationsCanvasCard>)}
      </div>}
    {draft && <WorkspaceOverlay label={competitors.some((item) => item.id === draft.id) ? '编辑竞品' : '新增竞品'} onClose={closeEditor}><form className="modal modal--wide operations-modal competitor-modal" onSubmit={(event) => { event.preventDefault(); void submit() }}><div className="operations-modal__head"><Heading level={3} accessibilityLevel={2} className="modal__title">{competitors.some((item) => item.id === draft.id) ? '编辑竞品' : '新增竞品'}</Heading><IconButton label="关闭" variant="ghost" size="sm" icon={<Icon name="close" size={16} />} type="button" onClick={closeEditor} /></div><div className="field-label">竞品名称 <span className="field-required">*</span></div><TextInput label="竞品名称" value={draft.name} isLabelHidden width="100%" isRequired hasAutoFocus placeholder="填写竞品名称" onChange={(nextValue) => setDraft({ ...draft, name: nextValue })} /><div className="field-label competitor-modal__label">竞品链接</div><TextInput label="竞品链接" isLabelHidden width="100%" type="url" value={draft.url} placeholder="https://" onChange={(nextValue) => setDraft({ ...draft, url: nextValue })} /><div className="field-label competitor-modal__label">竞品图片</div><div className="competitor-image-picker">{(previewUrl || draft.image?.url) && <img src={previewUrl || draft.image?.url} className="competitor-image-picker__drop" alt="竞品预览" />}
      <AttachmentPicker label="选择竞品图片" accept="image/*" single files={attachmentDraft.files} onRemove={attachmentDraft.remove} onFiles={attachmentDraft.add} isDisabled={saving} /></div>{attachmentDraft.error && <Banner status="error" title={<>{attachmentDraft.error}</>} />}<div className="modal__actions"><Button label="取消" variant="ghost" type="button" isDisabled={saving} onClick={closeEditor} /><Button label={'保存竞品'} variant="primary" type="submit" isDisabled={saving || !draft.name.trim()} isLoading={saving} /></div></form></WorkspaceOverlay>}
    {deleteTarget && <ConfirmDataDeletion title={'删除竞品「' + deleteTarget.name + '」？'} onClose={() => setDeleteTarget(null)} onDelete={() => onDelete(deleteTarget.id)} />}
  </div>
}
