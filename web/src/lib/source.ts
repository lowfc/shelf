import { actionName, tr } from './i18n'
import type { LibrarySource } from '../api/types'
import { longMonths } from './format'

function day(time?: string): string {
  if (!time) return ''
  const d = new Date(time)
  return Number.isNaN(d.getTime()) ? '' : `${d.getDate()}\u00a0${tr(longMonths[d.getMonth()]!)}\u00a0${d.getFullYear()}`
}

export function sourceName(s: Pick<LibrarySource, 'id' | 'name'>): string {
  return s.id === 'upload' ? actionName('Upload') : s.name
}

export function sourceWords(s: LibrarySource): string {
  if (!s.id) return tr('No known source')
  if (s.id === 'upload') return tr('Uploaded to Shelf')
  const when = day(s.at) ? tr(' on {0}', day(s.at)) : ''
  const map: Record<string, string> = {
    download: tr('Downloaded from {0}{1}', s.name, when),
    import: tr('From {0}, in the old bot\'s history', s.name),
    file: tr('Downloaded from {0}{1}, says its shelf.txt', s.name, when),
    folder: tr('From {0}, going by its folder', s.name),
  }
  return (s.by && map[s.by]) || s.name
}
