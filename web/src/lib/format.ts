import { locale, noun, tr } from './i18n'
import type { DownloadStatus } from '../api/types'

const pad = (n: number) => String(n).padStart(2, '0')
const hms = (s: number, padFirst: boolean) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = pad(s % 60)
  return h > 0 ? `${padFirst ? pad(h) : h}:${pad(m)}:${sec}` : `${padFirst ? pad(m) : m}:${sec}`
}
export const duration = (seconds?: number) => (!seconds || seconds < 0 ? '' : hms(Math.round(seconds), false))
export const elapsed = (seconds: number) => hms(Math.max(0, Math.floor(seconds)), true)
export function took(from: string | null, to: string | null): string {
  if (!from || !to) return '—'
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))
  return s < 60 ? tr('{0}s', s) : s < 3600 ? tr('{0}m {1}s', Math.floor(s / 60), pad(s % 60)) : tr('{0}h {1}m', Math.floor(s / 3600), pad(Math.floor((s % 3600) / 60)))
}
export const size = (bytes: number) => !bytes || bytes <= 0 ? '—' : bytes < 1e6 ? tr('{0} KB', Math.max(1, Math.round(bytes / 1e3))) : bytes < 1e9 ? tr('{0} MB', Math.round(bytes / 1e6)) : tr('{0} GB', (bytes / 1e9).toFixed(1))
export const plural = (n: number, word: string) => `${n} ${noun(n, word)}`
export const count = plural
export const numberText = (n: number) => n.toLocaleString(locale.value === 'ru' ? 'ru-RU' : 'en-US')
export function ago(time: string, now: number): string {
  const s = Math.floor((now - Date.parse(time)) / 1000)
  return s < 60 ? tr('just now') : s < 3600 ? tr('{0} ago', plural(Math.floor(s / 60), 'minute')) : s < 86400 ? tr('{0} ago', plural(Math.floor(s / 3600), 'hour')) : tr('{0} ago', plural(Math.floor(s / 86400), 'day'))
}
export const clock = (time: Date | string | number) => { const d = new Date(time); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const clockSeconds = (time: string | null) => (!time ? '—' : `${clock(time)}:${pad(new Date(time).getSeconds())}`)
export const longMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const finishedAt = (time: string | null, now: number) => { if (!time) return '—'; const d = new Date(time); return d.toDateString() === new Date(now).toDateString() ? clock(d) : `${d.getDate()} ${tr(longMonths[d.getMonth()]!).slice(0, 3)}` }
export const releaseDate = (date?: string) => { const m = date?.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${Number(m[3])} ${tr(longMonths[Number(m[2]) - 1] ?? '')} ${m[1]}` : (date ?? '') }
export const longDate = (time: string) => { const d = new Date(time); return Number.isNaN(d.getTime()) ? '' : `${tr(weekdays[d.getDay()]!)} ${d.getDate()} ${tr(longMonths[d.getMonth()]!)} ${d.getFullYear()}, ${clock(d)}` }
export const shortDay = (time: string) => new Date(time).toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short' })

const results: Record<DownloadStatus, string> = { queued: 'Queued', running: 'Downloading', done: 'Done', partial: 'Done with errors', failed: 'Failed', canceled: 'Canceled', skipped: 'Skipped' }
export const resultWord = (status: DownloadStatus) => tr(results[status])
export interface DownloadCounts { status: DownloadStatus; tracks_done: number; tracks_total: number; tracks_failed: number; tracks_unavailable: number; error?: string }
export const isIncompleteOnly = (d: Pick<DownloadCounts, 'status' | 'tracks_failed' | 'tracks_unavailable' | 'error'>) =>
  d.status === 'partial' && d.tracks_unavailable > 0 && d.tracks_failed === 0 && !d.error
export const downloadResultWord = (d: Pick<DownloadCounts, 'status' | 'tracks_failed' | 'tracks_unavailable' | 'error'>) => isIncompleteOnly(d) ? tr('Incomplete') : tr(results[d.status])
export const partialSummary = (d: Pick<DownloadCounts, 'tracks_done' | 'tracks_total' | 'tracks_failed' | 'tracks_unavailable'>) => [
  tr('{0} of {1} tracks', d.tracks_done, d.tracks_total), d.tracks_failed > 0 && d.tracks_unavailable > 0 ? tr('{0} failed', d.tracks_failed) : '', d.tracks_unavailable > 0 ? tr('{0} unavailable', d.tracks_unavailable) : '',
].filter(Boolean).join(' · ')
export const originWord = (origin: string, user = '') => origin === 'web' ? tr('Web') : origin === 'telegram' ? (user ? `@${user}` : 'Telegram') : origin === 'cli' ? tr('Shell') : origin
const kinds: Record<string, string> = { album: 'Album', track: 'Track', playlist: 'Playlist', artist: 'Artist', label: 'Label' }
export const kindWord = (kind: string) => kinds[kind] ? tr(kinds[kind]) : kind
