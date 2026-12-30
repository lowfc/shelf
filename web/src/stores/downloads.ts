import { tr } from '../lib/i18n'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { ApiError, errorText, get, post } from '../api/client'
import type { Download, DownloadDetail, DownloadEvent, DownloadList, ItemStatus, Ref } from '../api/types'
import { downloadResultWord, kindWord, partialSummary } from '../lib/format'
import { useSettings } from './settings'
import { useSources } from './sources'

export interface Notice { desk?: boolean; title: string; text: string; sub: string; cover: string; round: boolean; lamp: '' | 'ok' | 'warn' | 'bad'; to: string | null }
const refKey = (s: string, k: string, id: string) => `${s}:${k}:${id}`
const stripDetail = ({ tracks: _t, children: _c, provenance_path: _p, ...rest }: DownloadDetail): Download => rest
const day = 86_400_000
type ReadReason = 'reconnect' | 'progress' | 'completion'

export const useDownloads = defineStore('downloads', () => {
  const enabled = ref<boolean | null>(null), detecting = ref(false), detectError = ref(''), loadError = ref('')
  const items = ref<Record<number, Download>>({}), currents = ref<Record<number, string>>({}), details = ref<Record<number, DownloadDetail>>({}), detailErrors = ref<Record<number, string>>({})
  const historyNext = ref<number | null>(null), historyFloor = ref(0), notice = ref<Notice | null>(null)
  // The same catalog status can stay mounted across several downloads.
  const observed = new WeakMap<object, { snapshot: string; at: number }>()
  const historyReads = new WeakMap<Download, number>()
  const membership = ref(new Map<number, boolean>())
  const pending = new Map<number, { gen: number; reason: ReadReason }>(), openDetails = new Set<number>(), detailSeq = new Map<number, number>(), refreshing = new Set<number>()
  // Events carry progress but omit the item ref. Keep the latest until the first full row arrives.
  const unpaired = new Map<number, DownloadEvent>()
  const tracked = new Set<number>(), changes = new Map<number, number>()
  let revision = 0
  const changed = (id: number, since: number) => (changes.get(id) ?? 0) > since
  const touch = (id: number) => { changes.set(id, ++revision); tracked.add(id) }
  let loadSeq = 0, inFlight: Promise<void> | null = null

  function put(list: Download[]) {
    for (const d of list) {
      if (d.status === 'queued' || d.status === 'running') tracked.add(d.id)
      // Keep the last confirmed membership when a response omits it.
      if (d.in_library !== undefined) membership.value.set(d.id, d.in_library)
      unpaired.delete(d.id)
      items.value[d.id] = d
    }
  }
  function putHistory(rows: Download[], since: number) {
    const current = rows.filter(d => !changed(d.id, since))
    put(current)
    for (const d of current) historyReads.set(items.value[d.id]!, since)
  }
  function clear() {
    for (const id of detailSeq.keys()) detailSeq.set(id, (detailSeq.get(id) ?? 0) + 1)
    unpaired.clear(); tracked.clear(); changes.clear(); membership.value.clear(); openDetails.clear(); items.value = {}; currents.value = {}; details.value = {}; detailErrors.value = {}; historyNext.value = null; historyFloor.value = 0; loadError.value = ''; notice.value = null
  }
  const loadGeneration = () => loadSeq
  function markDisabled(expectedGen?: number): boolean {
    if (expectedGen !== undefined && expectedGen !== loadSeq) return false
    loadSeq++; inFlight = null; enabled.value = false; detectError.value = ''; detecting.value = false; clear(); return true
  }

  async function load() {
    const since = ++revision, seen = new Set<number>()
    for (const d of [...running.value, ...queued.value]) tracked.add(d.id)
    const seq = ++loadSeq; detecting.value = true
    const run = (async () => {
      try {
        const active = await get<DownloadList>('/api/downloads?status=queued,running&limit=200')
        if (seq !== loadSeq) return
        enabled.value = true; detectError.value = ''
        for (const [id, d] of Object.entries(items.value)) if (!changed(d.id, since) && (d.status === 'queued' || d.status === 'running')) delete items.value[Number(id)]
        for (const d of active.downloads) seen.add(d.id)
        put(active.downloads.filter(d => !changed(d.id, since)))
        const [hist, failed] = await Promise.all([get<DownloadList>('/api/downloads?status=done,partial,failed,canceled,skipped&limit=50'), get<DownloadList>('/api/downloads?status=failed&limit=200')])
        if (seq !== loadSeq) return
        // A live event can finish a download while either list is in flight.
        for (const d of Object.values(items.value)) {
          if (!changed(d.id, since) && !tracked.has(d.id)) delete items.value[d.id]
        }
        const rows = [...failed.downloads, ...hist.downloads]
        putHistory(rows, since)
        for (const d of rows) seen.add(d.id)
        loadError.value = ''; historyNext.value = hist.next; historyFloor.value = hist.next ?? 0
      } catch (err) {
        if (seq !== loadSeq) return
        if (err instanceof ApiError && err.status === 404) { enabled.value = false; detectError.value = ''; clear(); return }
        if (enabled.value !== true) detectError.value = errorText(err); else loadError.value = errorText(err); throw err
      } finally { if (seq === loadSeq) detecting.value = false }
      // An older retry may finish below the first page of history while offline.
      await Promise.allSettled([
        ...[...openDetails].map(id => fetchDetail(id, true)),
        ...[...tracked].filter(id => !seen.has(id) && !changed(id, since) && !openDetails.has(id)).map(id => fetchUnknown(id, 'reconnect')),
      ])
    })()
    inFlight = run
    try { return await run } finally { if (inFlight === run) inFlight = null }
  }
  async function detect(force = false) {
    let run = !force && inFlight ? inFlight : load()
    while (true) { try { await run } catch {}; if (!inFlight || inFlight === run) return; run = inFlight }
  }
  async function loadMore() {
    if (historyNext.value === null) return
    const since = ++revision, gen = loadSeq, page = await get<DownloadList>(`/api/downloads?status=done,partial,failed,canceled,skipped&limit=50&before=${historyNext.value}`)
    if (gen === loadSeq && enabled.value !== false) { putHistory(page.downloads, since); historyNext.value = page.next; historyFloor.value = page.next ?? 0 }
  }
  async function fetchDetail(id: number, recordMissing = false): Promise<DownloadDetail | undefined> {
    const since = revision
    openDetails.add(id); const seq = (detailSeq.get(id) ?? 0) + 1; detailSeq.set(id, seq)
    try {
      const d = await get<DownloadDetail>(`/api/downloads/${id}`)
      if (detailSeq.get(id) !== seq || !openDetails.has(id) || enabled.value === false) return d
      if (changed(id, since) && items.value[id]?.status !== d.status) return fetchDetail(id, recordMissing)
      delete detailErrors.value[id]; details.value[id] = d
      const current = items.value[id]
      if (d.parent_id === null && !(current && changed(id, since) && behind(d, current))) put([stripDetail(d)])
      return d
    } catch (err) {
      if (detailSeq.get(id) !== seq || !openDetails.has(id) || enabled.value === false) return undefined
      if (recordMissing && ((err instanceof ApiError && err.status === 404) || !details.value[id])) {
        if (err instanceof ApiError && err.status === 404) delete details.value[id]
        detailErrors.value[id] = errorText(err); return undefined
      }
      throw err
    }
  }
  const loadDetail = (id: number) => fetchDetail(id, false)
  const closeDetail = (id: number) => { openDetails.delete(id); detailSeq.set(id, (detailSeq.get(id) ?? 0) + 1); delete details.value[id]; delete detailErrors.value[id] }
  async function fetchUnknown(id: number, reason: ReadReason): Promise<boolean> {
    const current = pending.get(id)
    // Only duplicate reads for the same phase can share a request. A reconnect
    // may still be reading a previous attempt when the retry starts.
    if (current?.gen === loadSeq && current.reason === reason) return false
    const read = { gen: loadSeq, reason }
    pending.set(id, read)
    try {
      const d = await get<DownloadDetail>(`/api/downloads/${id}`)
      if (pending.get(id) !== read || read.gen !== loadSeq || enabled.value === false) return false
      tracked.add(id)
      const row = stripDetail(d), event = unpaired.get(id), existing = items.value[id]
      if (reason === 'reconnect') put([row])
      else if (event && behind(row, event)) put([withEvent(row, event)])
      else if (!existing || !behind(row, existing)) put([row])
      return true
    } catch { return false } finally { if (pending.get(id) === read) pending.delete(id) }
  }
  const refreshDetail = (id: number) => { if (!refreshing.has(id)) { refreshing.add(id); setTimeout(() => { refreshing.delete(id); if (details.value[id]) loadDetail(id).catch(() => {}) }, 1000) } }

  function behind(row: Download, progress: Download | DownloadEvent) {
    if (progress.status !== 'running') return false
    return row.status === 'queued' || (row.status === 'running' &&
      (row.tracks_done < progress.tracks_done || row.tracks_failed < progress.tracks_failed ||
       row.tracks_unavailable < progress.tracks_unavailable || row.bytes < progress.bytes))
  }
  function withEvent(row: Download, e: DownloadEvent): Download {
    const { current: _c, ...fields } = e
    const ended = e.status !== 'queued' && e.status !== 'running'
    return {
      ...row, ...fields, in_library: undefined,
      started_at: e.status === 'queued' ? null : row.started_at ?? (e.status === 'running' ? new Date().toISOString() : null),
      finished_at: ended ? row.finished_at ?? new Date().toISOString() : null,
    }
  }
  function applyEvent(e: DownloadEvent) {
    if (enabled.value === false) return
    if (e.current) currents.value[e.id] = e.current; else if (e.status !== 'running') delete currents.value[e.id]
    const known = items.value[e.id], ended = e.status !== 'queued' && e.status !== 'running'
    const justEnded = ended && e.parent_id === null && (!known || known.status === 'queued' || known.status === 'running')
    if (e.parent_id === null) {
      touch(e.id)
      if (!known) unpaired.set(e.id, e)
      else if (!ended) pending.delete(e.id)
    }
    if (known) items.value[e.id] = withEvent(known, e)
    if (e.parent_id === null && (ended || !known)) {
      const read = fetchUnknown(e.id, ended ? 'completion' : 'progress')
      if (justEnded) void read.then((ok) => { if (ok && enabled.value !== false) announce(e.id) })
    }
    if (details.value[e.id]) refreshDetail(e.id); if (e.parent_id !== null && details.value[e.parent_id]) refreshDetail(e.parent_id)
  }
  function announce(id: number) {
    const d = items.value[id]; if (!d) return
    const level = useSettings().notices, failure = d.status === 'failed' || d.status === 'partial'
    if (level === 'off' || (level === 'failures' && !failure) || (!failure && d.status !== 'done')) return
    const base = { text: d.title || d.url, cover: d.cover_url, round: d.kind === 'artist', to: `/downloads/${d.id}` }
    notice.value = d.status === 'failed' ? { ...base, title: tr('Failed'), sub: d.error || tr('The download failed'), lamp: 'bad' }
      : d.status === 'partial' ? { ...base, title: downloadResultWord(d), sub: partialSummary(d), lamp: 'warn' }
      : { ...base, title: tr('Downloaded'), sub: [kindWord(d.kind), d.artist].filter(Boolean).join(' · '), lamp: 'ok' }
  }

  const all = computed(() => Object.values(items.value).sort((a, b) => a.id - b.id))
  const running = computed(() => all.value.filter((d) => d.status === 'running'))
  const queued = computed(() => all.value.filter((d) => d.status === 'queued'))
  const busy = computed(() => running.value.length + queued.value.length > 0)
  const history = computed(() => all.value.filter((d) => d.status !== 'queued' && d.status !== 'running' && d.id >= historyFloor.value).reverse())
  const ahead = (d: Download) => all.value.filter((x) => x.source === d.source && x.id < d.id && (x.status === 'queued' || x.status === 'running')).length
  const failedSince = (now: number) => all.value.filter((d) => d.status === 'failed' && d.finished_at && now - Date.parse(d.finished_at) < day).length
  const deskNotice = computed(() => (notice.value?.lamp || notice.value?.desk ? notice.value : null))
  const byRef = computed(() => {
    const latest = new Map<string, Download>()
    const active = (d: Download) => d.status === 'queued' || d.status === 'running'
    const finished = (d: Download) => d.finished_at ? Date.parse(d.finished_at) : 0
    for (const d of all.value) {
      const key = refKey(d.source, d.kind, d.item_id)
      const prev = latest.get(key)
      // Retry keeps its original ID, even when newer downloads have finished.
      if (prev && !active(d) && (active(prev) || finished(prev) > finished(d))) continue
      latest.set(key, d)
    }
    return latest
  })

  async function queue(ref_: Ref, opts: { format?: string; force?: boolean; title?: string; cover?: string } = {}) {
    try {
      const response = await post<Download>('/api/downloads', { ref: ref_, format: opts.format, force: opts.force })
      // Queue allocates a new ID. Any row already present was read after creation.
      const early = unpaired.get(response.id)
      const d = items.value[response.id] ?? (early ? withEvent(response, early) : response)
      touch(d.id)
      put([d])
      if (d.status !== 'queued' && d.status !== 'running' && d.status !== 'skipped') return d
      membership.value.set(d.id, d.in_library ?? !!opts.force)
      const label = useSources().formatLabel(d.source, d.format), skipped = d.status === 'skipped', waiting = ahead(d)
      notice.value = { title: skipped ? tr('Already in the library') : tr('Queued'), text: d.title || opts.title || '', sub: skipped ? tr('Nothing to download') : [kindWord(ref_.kind), label, waiting ? tr('{0} ahead of it', waiting) : ''].filter(Boolean).join(' · '), cover: d.cover_url || opts.cover || '', round: ref_.kind === 'artist', lamp: '', desk: opts.force, to: '/downloads' }
      return d
    } catch (err) { notice.value = { title: tr('Couldn\'t queue'), text: opts.title ?? '', sub: errorText(err), cover: opts.cover ?? '', round: false, lamp: 'bad', to: null }; return null }
  }
  async function cancel(id: number) {
    const since = revision
    const d = await post<Download>(`/api/downloads/${id}/cancel`)
    if (changed(id, since)) return
    pending.delete(id); touch(id); put([d])
  }
  async function retry(id: number) {
    // The queued event can make this older retry appear latest before the POST returns.
    const current = items.value[id] ?? details.value[id]
    const latest = current && byRef.value.get(refKey(current.source, current.kind, current.item_id))
    const inLibrary = latest && (latest.status === 'done' || latest.status === 'skipped' || membership.value.get(latest.id))
    // A retry can leave the failed list while its POST is still in flight.
    const since = revision, gen = loadSeq, wasTracked = tracked.has(id)
    tracked.add(id)
    let d: Download
    try {
      d = await post<Download>(`/api/downloads/${id}/retry`)
    } catch (err) {
      if (!wasTracked && !changed(id, since) && items.value[id]?.status !== 'running' && items.value[id]?.status !== 'queued') tracked.delete(id)
      throw err
    }
    if (enabled.value === false) return
    const refreshed = items.value[id]
    // A reconnect can observe this attempt before the retry response arrives.
    if (changed(id, since) || (refreshed && (refreshed.status !== current?.status ||
      refreshed.finished_at !== current?.finished_at || refreshed.started_at !== current?.started_at))) {
      if (items.value[id]?.status === 'running' || items.value[id]?.status === 'queued') {
        membership.value.set(id, d.in_library ?? !!inLibrary)
        if (details.value[id]) await loadDetail(id)
      }
      return
    }
    pending.delete(id); touch(id)
    if (inLibrary !== undefined) membership.value.set(id, inLibrary)
    put([d])
    if (details.value[id]) await loadDetail(id)
    else if (gen !== loadSeq || inFlight) {
      // If the POST won the race with a reload, its queued snapshot may already be stale.
      await fetchUnknown(id, 'reconnect')
    }
  }
  function liveStatus(ref_: Ref, known?: ItemStatus, catalog?: object): ItemStatus | undefined {
    const d = byRef.value.get(refKey(ref_.source, ref_.kind, ref_.id))
    const snapshot = d ? `${d.id}:${d.status}:${d.finished_at ?? ''}:${d.in_library ?? ''}` : ''
    const origin = known ?? catalog
    if (origin && !observed.has(origin)) observed.set(origin, { snapshot, at: ++revision })
    if (!d) return known
    const observation = origin && observed.get(origin)
    const fresh = observation && (observation.snapshot === snapshot ||
      (!tracked.has(d.id) && (historyReads.get(d) ?? Infinity) < observation.at))
    const active = d.status === 'queued' || d.status === 'running'
    // A fresh catalog response includes child downloads absent from standalone history.
    if (!active && fresh && (!known || known.state === 'in_library')) return known
    if (!active && (known?.state === 'partial' || known?.state === 'failed')) {
      const id = known.download_id ?? 0
      if (fresh && id >= d.id) return known
      if (!tracked.has(d.id) && d.in_library !== true && (id > d.id || (id === d.id && d.status === 'done'))) return known
    }
    if (!active && d.kind !== 'artist' && d.kind !== 'label') {
      if (d.in_library === true) return { state: 'in_library', download_id: d.id }
      if (d.in_library === false && (d.status === 'done' || d.status === 'skipped')) return undefined
    }
    if (d.status === 'failed' || d.status === 'partial' || d.status === 'canceled') {
      if (membership.value.get(d.id) ?? (known?.state === 'in_library')) return { state: 'in_library' }
      if (d.status === 'canceled') return undefined
    }
    return { state: d.status === 'done' || d.status === 'skipped' ? 'in_library' : d.status, download_id: d.id, tracks_done: d.tracks_done, tracks_total: d.tracks_total, tracks_failed: d.tracks_failed, tracks_unavailable: d.tracks_unavailable, error: d.error || undefined }
  }
  return {
    enabled, detecting, detectError, loadError, items, currents, details, detailErrors, historyNext, notice, deskNotice,
    load, detect, loadGeneration, markDisabled, loadMore, loadDetail, closeDetail, applyEvent, queue, cancel, retry, ahead, all, running, queued, busy, history, failedSince, liveStatus,
  }
})
