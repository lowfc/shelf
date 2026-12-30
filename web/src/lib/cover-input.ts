import { onBeforeUnmount, onMounted, ref } from 'vue'
import { tr } from './i18n'

const formats = ['image/jpeg', 'image/png']
export const coverAccept = formats.join(',')
export const pasteKey = /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘V' : 'Ctrl+V'

export function coverFile(files: File[]): File {
  if (files.length > 1) throw new Error(tr('Choose one image at a time.'))
  const f = files[0]
  if (!f) throw new Error(tr('Copy a JPEG or PNG image first.'))
  const type = f.type.toLowerCase() || (/\.png$/i.test(f.name) ? 'image/png' : /\.jpe?g$/i.test(f.name) ? 'image/jpeg' : '')
  if (!formats.includes(type) || !f.size) throw new Error(tr('Use a JPEG or PNG image.'))
  if (f.size > 32 * 1024 * 1024) throw new Error(tr('The image exceeds 32 MiB.'))
  return type === f.type && f.name ? f : new File([f], f.name || (type === 'image/png' ? 'cover.png' : 'cover.jpg'), { type })
}

// Only the explicit Paste button reads the clipboard. A native paste already
// carries its files and must keep working without clipboard permissions.
export async function readCoverClipboard(): Promise<File[]> {
  const result: File[] = []
  for (const item of await navigator.clipboard.read()) {
    const type = formats.find((t) => item.types.includes(t))
    if (type) result.push(new File([await item.getType(type)], type === 'image/png' ? 'cover.png' : 'cover.jpg', { type }))
  }
  return result
}

const isImage = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|heic|avif|bmp|svg)$/i.test(f.name)
function filesOf(dt: DataTransfer): File[] {
  const files = Array.from(dt.files ?? [])
  if (files.length) return files
  return Array.from(dt.items ?? []).flatMap((item) => item.kind === 'file' ? item.getAsFile() ?? [] : [])
}

// Capture drops before the album importer. Leave mixed audio/image selections
// to the importer unless a dedicated cover dialog owns the entire window.
export function useCoverTransfer(enabled: () => boolean, receive: (files: File[]) => void, exclusive = false) {
  const dragging = ref(false)
  let depth = 0
  function reset() { depth = 0; dragging.value = false }
  function paste(e: ClipboardEvent) {
    if (!enabled() || e.defaultPrevented || !e.clipboardData) return
    const files = filesOf(e.clipboardData)
    if (!files.length || !files.every(isImage)) return
    if (e.target instanceof Element && e.target.closest('input:not([type=file]), textarea, [contenteditable=true]') && e.clipboardData.types?.includes('text/plain')) return
    e.preventDefault()
    receive(files)
  }
  function drag(e: DragEvent) {
    const dt = e.dataTransfer
    if (!enabled() || !dt?.types.includes('Files')) return
    const items = Array.from(dt.items ?? []).filter((i) => i.kind === 'file')
    if (!exclusive && (!items.length || items.some((i) => !i.type.startsWith('image/')))) return
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter') depth++
    dragging.value = true
    dt.dropEffect = 'copy'
  }
  function leave() { if (--depth <= 0) reset() }
  function drop(e: DragEvent) {
    reset()
    if (!enabled() || !e.dataTransfer) return
    const files = filesOf(e.dataTransfer)
    if (!files.length || (!exclusive && !files.every(isImage))) return
    e.preventDefault()
    e.stopPropagation()
    receive(files)
  }
  onMounted(() => {
    window.addEventListener('paste', paste)
    window.addEventListener('dragenter', drag, true)
    window.addEventListener('dragover', drag, true)
    window.addEventListener('dragleave', leave, true)
    window.addEventListener('drop', drop, true)
    window.addEventListener('dragend', reset)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('paste', paste)
    window.removeEventListener('dragenter', drag, true)
    window.removeEventListener('dragover', drag, true)
    window.removeEventListener('dragleave', leave, true)
    window.removeEventListener('drop', drop, true)
    window.removeEventListener('dragend', reset)
  })
  return dragging
}
