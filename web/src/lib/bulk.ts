import { tr } from './i18n'
import type { RunLine, RunProgress, RunSummary } from '../api/types'
import { count } from './format'
import { issueName } from './tags'

export const bulkFixes = ['no_releasedate', 'values_differ', 'tags_disagree', 'various_artists', 'replaygain']
export const fixName = (fix: string) => (fix === 'replaygain' ? 'ReplayGain' : issueName(fix))
const fixCount = (n: number) => count(n, 'fix')
export const runTitle = (fixes: string[]) => (fixes.length === 1 ? tr('Run: {0}', fixName(fixes[0]!)) : tr('Run: {0}', fixCount(fixes.length)))
export const runSub = (r: RunSummary) => `${count(r.albums, 'album')} · ${count(r.files, 'file')}`

export function lineText(l: RunLine): string {
  if (l.state === 'skipped' || l.state === 'failed') return `${l.album}: ${tr(l.state)}, ${l.message}`
  if (l.files === 0) return `${l.album}: ${l.message || tr('nothing to change')}`
  return l.fixes > 0 ? `${l.album}: ${fixCount(l.fixes)}, ${count(l.files, 'file')}` : `${l.album}: ${count(l.files, 'file')}`
}

export const backupWords = (size: string) => tr('This run rewrites up to {0}. Incremental backups will copy these files again.', size)

export function meterCells(r: Pick<RunProgress, 'total' | 'done' | 'skipped' | 'failed'>) {
  const total = Math.min(r.total, 40), scale = r.total > 0 ? total / r.total : 0
  return { total, done: Math.floor(r.done * scale), failed: Math.floor((r.skipped + r.failed) * scale) }
}

export const ended = (r: Pick<RunProgress, 'state'>) => r.state !== 'queued' && r.state !== 'writing'
