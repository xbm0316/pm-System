import { editorStateJSONToMarkdown, markdownToEditorStateJSON } from '@astryxdesign/richtext/markdown'
import type { SerializedEditorState } from 'lexical'

function stripHtml(value: string) {
  if (typeof DOMParser === 'undefined') return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const document = new DOMParser().parseFromString(value, 'text/html')
  return document.body.textContent?.replace(/\s+/g, ' ').trim() || ''
}

export function isRichTextState(value: string) {
  if (!value.trim()) return false
  try {
    const parsed = JSON.parse(value) as { root?: { type?: string; children?: unknown[] } }
    return parsed.root?.type === 'root' && Array.isArray(parsed.root.children)
  } catch {
    return false
  }
}

/** Converts old plain text/contentEditable HTML into the serialized state expected by Astryx RichTextEditor. */
export function normalizeRichTextValue(value: string) {
  if (!value.trim()) return ''
  if (isRichTextState(value)) return value
  return markdownToEditorStateJSON(stripHtml(value))
}

export function appendPlainTextToRichText(value: string, text: string) {
  const state = JSON.parse(normalizeRichTextValue(value) || markdownToEditorStateJSON('')) as SerializedEditorState
  const paragraphs = text.split(/\r?\n/u).map((line) => ({
    type: 'paragraph', version: 1, direction: null, format: '', indent: 0, textFormat: 0, textStyle: '',
    children: line ? [{ type: 'text', version: 1, text: line, format: 0, detail: 0, mode: 'normal', style: '' }] : [],
  }))
  state.root.children = value.trim() ? [...state.root.children, ...paragraphs] : paragraphs
  return JSON.stringify(state)
}

/** Returns a searchable/card-safe text representation for serialized rich text. */
export function richTextPlainText(value: string) {
  if (!value.trim()) return ''
  if (!isRichTextState(value)) return stripHtml(value)
  try {
    return editorStateJSONToMarkdown(value).replace(/[`*_>#\[\]()]/g, '').replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim()
  } catch {
    return ''
  }
}
