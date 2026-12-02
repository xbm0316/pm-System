import { fetchLocalBlob } from './localFiles'

function toPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((image) => {
    if (image) resolve(image)
    else reject(new Error('无法生成商品图片'))
  }, 'image/png'))
}

export async function prepareProductImageClipboard(sources: string[], columns: number) {
  if (!sources.length) throw new Error('暂无可复制的图片')
  const cols = Math.min(columns, sources.length)
  const rows = Math.ceil(sources.length / cols)
  const tile = Math.min(640, Math.floor(Math.sqrt(6_000_000 / (rows * cols))), Math.floor(8192 / Math.max(cols, rows)))
  if (!tile) throw new Error('图片过多，无法一次复制')
  const sheet = document.createElement('canvas')
  sheet.width = tile * cols
  sheet.height = tile * rows
  const sheetContext = sheet.getContext('2d')
  const preview = document.createElement('canvas')
  const previewContext = preview.getContext('2d')
  if (!sheetContext || !previewContext) throw new Error('无法生成商品图片')

  const html: string[] = []
  for (const [index, src] of sources.entries()) {
    let bitmap: ImageBitmap
    try {
      bitmap = await createImageBitmap(await fetchLocalBlob(src))
    } catch {
      throw new Error(`无法读取第 ${index + 1} 张商品图片`)
    }
    try {
      const ratio = Math.min(1, tile / bitmap.width, tile / bitmap.height)
      preview.width = Math.max(1, Math.round(bitmap.width * ratio))
      preview.height = Math.max(1, Math.round(bitmap.height * ratio))
      previewContext.drawImage(bitmap, 0, 0, preview.width, preview.height)
      const x = (index % cols) * tile + (tile - preview.width) / 2
      const y = Math.floor(index / cols) * tile + (tile - preview.height) / 2
      sheetContext.drawImage(preview, x, y)
      html.push(`<img src="${preview.toDataURL('image/png')}" alt="商品图片 ${index + 1}">`)
    } finally {
      bitmap.close()
    }
  }

  return {
    html: new Blob([html.join('\n')], { type: 'text/html' }),
    png: await toPng(sheet),
  }
}
