import { actionName, tr } from './i18n'
import type { ChangeFile, LibraryChange } from '../api/types'
import { baseName } from './async'
import { runTitle } from './bulk'
import { count, size } from './format'

export const stateWord = (c: LibraryChange) =>
  c.undone ? tr('Undone') : c.state === 'partial' ? tr('Partial') : c.state === 'failed' ? tr('Failed') : c.kind === 'delete' ? (c.state === 'done' ? tr('Deleted') : tr('Deleting')) : c.uploaded?.move ? tr('Moved') : c.kind === 'upload' ? tr('Uploaded') : (c.state === 'done' ? tr('Saved') : tr('Saving'))
export const stateClass = (c: LibraryChange) => (c.undone ? 'canceled' : c.state === 'done' || c.state === 'partial' || c.state === 'failed' ? c.state : 'run')
export const reversible = (c: LibraryChange) => c.kind !== 'delete' && c.kind !== 'upload' && (c.state === 'done' || c.state === 'partial')
export const changeTitle = (c: LibraryChange) => (c.run ? runTitle(c.run.fixes) : c.kind === 'delete' ? actionName('Delete') : c.uploaded?.move ? tr('Moved “{0}” to “{1}”', c.uploaded.move.title, c.title) : c.kind === 'upload' ? actionName('Upload') : c.tags === 0 && c.cover ? tr('Save: cover') : actionName('Save'))
export const changeTags = (c: LibraryChange) => (c.kind === 'delete' || c.kind === 'upload' ? '' : c.tags > 0 && c.cover ? tr('{0} · Cover', c.tags) : c.cover ? tr('Cover') : String(c.tags))
export const changeTagWords = (c: LibraryChange) => (c.kind === 'delete' || c.kind === 'upload' ? '' : c.cover ? changeTags(c) : count(c.tags, 'tag'))
export const keyWord = (c: LibraryChange) => `${c.undone ? tr('Redo') : tr('Undo')}${c.run ? tr(' run') : ''}`
export const runNote = (c: LibraryChange) => !c.run ? '' : tr('{0} the run on {1}.', c.undone ? tr('Redoes') : tr('Undoes'), c.run.albums === 1 ? tr('its album') : tr('all {0} albums', c.run.albums))
export const undoSlot = (c: LibraryChange) => c.kind !== 'delete' && c.kind !== 'upload' && c.state !== 'failed'

export function slotWords(c: LibraryChange, files: ChangeFile[] = []): string {
  if (c.uploaded?.move) return tr('Moved').toUpperCase()
  const tracks = files.filter((f) => f.kind === 'audio').length
  if (c.state === 'queued' || c.state === 'writing') return (tracks > 0 ? tr('Saving {0}', count(tracks, 'file')) : tr('Saving')).toUpperCase()
  if (c.run) return tr('Run on {0}', count(c.run.albums, 'album')).toUpperCase()
  if (c.tags === 0) return c.cover ? tr('COVER') : count(0, 'tag').toUpperCase()
  if (c.cover) return tr('{0} and cover', count(c.tags, 'tag')).toUpperCase()
  return (tracks > 0 ? tr('{0} on {1}', count(c.tags, 'tag'), count(tracks, 'track')) : count(c.tags, 'tag')).toUpperCase()
}

export interface HistoryLine { track: string; key: string; before: string; after: string }
const deepName = (path: string) => path.split('/').slice(-2).join('/')
export function historyLines(files: ChangeFile[], run = false): HistoryLine[] {
  const label = run ? deepName : baseName, audio = files.filter((f) => f.kind === 'audio')
  const groups = new Map<string, { key: string; before: string; after: string; paths: string[] }>()
  for (const f of audio) for (const k of f.keys) {
    const before = k.before.join(', '), after = k.after.join(', '), id = JSON.stringify([k.key, before, after])
    const g = groups.get(id) ?? { key: k.key, before, after, paths: [] }; g.paths.push(f.path); groups.set(id, g)
  }
  const lines: HistoryLine[] = []
  for (const g of groups.values()) {
    if (g.paths.length === audio.length && audio.length > 1) lines.push({ track: tr('All tracks'), key: g.key, before: g.before, after: g.after })
    else for (const p of g.paths) lines.push({ track: label(p), key: g.key, before: g.before, after: g.after })
  }
  const folder = files.some((f) => f.kind === 'cover')
  const changed = audio.filter((f) => f.cover_before !== f.cover_after)
  const covers = folder ? [tr('All tracks')] : changed.map((f) => label(f.path))
  for (const track of covers) lines.push({ track, key: tr('Cover'), before: '', after: tr('Changed') })
  return lines
}

export interface DeletedLine { label: string; value: string }
const navidromeWords: Record<string, string> = {
  waiting: 'Waiting for its scan', purges: 'Forgets missing files by itself', off: 'Not set up in Shelf',
  none: "Its scan marked no track missing. Remove the tracks on Navidrome's Missing Files page.",
  failed: "Didn't answer. Remove the tracks on Navidrome's Missing Files page.",
}
export function deletedLines(c: LibraryChange): DeletedLine[] {
  const d = c.deleted; if (!d) return []
  const lines: DeletedLine[] = [{ label: tr('Folder'), value: c.folder }, { label: tr('Files'), value: `${count(d.files, 'file')}, ${size(d.bytes)}` }]
  if (d.albums.length > 0) lines.push({ label: tr('Also'), value: d.albums.map((a) => tr('{0} by {1}', a.title, a.artist)).join('; ') })
  if (d.forgot > 0) lines.push({ label: tr('Downloads'), value: d.forgot === 1 ? tr('1 item downloads again') : tr('{0} items download again', d.forgot) })
  const nav = d.navidrome === 'removed' ? tr('Forgot {0}', count(d.navidrome_tracks, 'track')) : navidromeWords[d.navidrome]
  if (nav) lines.push({ label: 'Navidrome', value: tr(nav) })
  return lines
}

export function uploadedLines(c: LibraryChange): DeletedLine[] {
  const u = c.uploaded; if (!u) return []
  if (u.move) return [{ label: tr('Track'), value: u.move.title }, { label: tr('From'), value: u.move.from }, { label: tr('To'), value: u.move.to }]
  const filePart = u.files === u.audio_files ? count(u.audio_files, 'track') : `${count(u.audio_files, 'track')}, ${count(u.files, 'file')}`
  const lines: DeletedLine[] = [{ label: tr('Folder'), value: c.folder }, { label: tr('Files'), value: `${filePart}, ${size(u.bytes)}` }]
  if (u.archive) lines.push({ label: tr('Archive'), value: u.archive })
  if (u.cover_promoted) lines.push({ label: tr('Cover'), value: u.cover_promoted })
  if (u.skipped > 0) lines.push({ label: tr('Skipped'), value: count(u.skipped, 'file') })
  return lines
}
