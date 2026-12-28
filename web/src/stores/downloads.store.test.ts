import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Download, DownloadEvent, DownloadStatus } from '../api/types'
import { download, list, Reply, source, stubApi } from '../testing/api'
import { useDownloads } from './downloads'
import { useSettings, type NoticeLevel } from './settings'
import { useSources } from './sources'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const event = (id: number, over: Partial<DownloadEvent> = {}): DownloadEvent => ({
  id,
  parent_id: null,
  status: 'running',
  tracks_done: 0,
  tracks_total: 0,
  tracks_failed: 0,
  tracks_unavailable: 0,
  current: '',
  bytes: 0,
  error: '',
  ...over,
})

function lists(active: ReturnType<typeof download>[], history: ReturnType<typeof download>[] = [], next: number | null = null) {
  return {
    '/api/downloads?status=queued,running': list(active),
    '/api/downloads?status=done,': list(history, next),
    '/api/downloads?status=failed': list(history.filter((d) => d.status === 'failed')),
  }
}

test('a download event updates the right row', async () => {
  stubApi(lists([download(1), download(2, { status: 'running' })]))
  const s = useDownloads()
  await s.load()
  s.applyEvent(event(2, { tracks_done: 3, tracks_total: 12, current: 'Under the Glasshouse' }))
  expect(s.items[2]).toMatchObject({ tracks_done: 3, tracks_total: 12, title: 'Album 2' })
  expect(s.items[1]).toMatchObject({ tracks_done: 0 })
  expect(s.currents[2]).toBe('Under the Glasshouse')
})

test('the lamp follows running and queued downloads', async () => {
  stubApi({ ...lists([download(1)]), '/api/downloads/1': { ...download(1, { status: 'done' }), tracks: [], children: [], provenance_path: '' } })
  const s = useDownloads()
  await s.load()
  expect(s.busy).toBe(true)
  s.applyEvent(event(1, { status: 'done' }))
  expect(s.busy).toBe(false)
  expect(s.history.map((d) => d.id)).toEqual([1])
})

test('a download from the bot appears when its first event comes', async () => {
  stubApi({ ...lists([]), '/api/downloads/9': { ...download(9, { title: 'From the bot' }), tracks: [], children: [], provenance_path: '' } })
  const s = useDownloads()
  await s.load()
  s.applyEvent(event(9, { status: 'queued' }))
  await vi.waitFor(() => expect(s.items[9]?.title).toBe('From the bot'))
})

test('an album of an artist stays out of the lists', async () => {
  const calls = stubApi(lists([]))
  const s = useDownloads()
  await s.load()
  const before = calls.length
  s.applyEvent(event(5, { parent_id: 4 }))
  expect(calls).toHaveLength(before)
  expect(s.items[5]).toBeUndefined()
})

test('the queue runs oldest first and the history newest first', async () => {
  stubApi(lists([download(3), download(2)], [download(1, { status: 'done' }), download(0, { status: 'failed' })]))
  const s = useDownloads()
  await s.load()
  expect(s.queued.map((d) => d.id)).toEqual([2, 3])
  expect(s.history.map((d) => d.id)).toEqual([1, 0])
})

test('failed downloads count for 24 hours', async () => {
  const now = Date.parse('2026-11-04T12:00:00Z')
  stubApi(
    lists(
      [],
      [
        download(2, { status: 'failed', finished_at: '2026-11-04T11:00:00Z' }),
        download(1, { status: 'failed', finished_at: '2026-11-02T11:00:00Z' }),
      ],
    ),
  )
  const s = useDownloads()
  await s.load()
  expect(s.failedSince(now)).toBe(1)
})

test('an old failure counted for the number stays out of the history', async () => {
  stubApi({
    '/api/downloads?status=queued,running': list([]),
    '/api/downloads?status=done,': list([download(50, { status: 'done' })], 50),
    '/api/downloads?status=failed': list([download(3, { status: 'failed' })]),
  })
  const s = useDownloads()
  await s.load()
  expect(s.history.map((d) => d.id)).toEqual([50])
})

test('Load more reads the next page of the history', async () => {
  stubApi({
    '/api/downloads?status=queued,running': list([]),
    '/api/downloads?status=failed': list([]),
    '/api/downloads?status=done,': (url: string) =>
      url.includes('before=50') ? list([download(49, { status: 'done' })]) : list([download(50, { status: 'done' })], 50),
  })
  const s = useDownloads()
  await s.load()
  await s.loadMore()
  expect(s.history.map((d) => d.id)).toEqual([50, 49])
  expect(s.historyNext).toBeNull()
})

test('queuing shows the slot with the format and what is ahead', async () => {
  useSources().list = [source('qobuz', 'Qobuz')]
  stubApi({ ...lists([download(1, { status: 'running' })]), '/api/downloads': (_: string, i?: RequestInit) => (i?.method === 'POST' ? new Reply(201, download(2)) : list([])) })
  const s = useDownloads()
  await s.load()
  await s.queue({ source: 'qobuz', kind: 'album', id: 'album-2' })
  expect(s.notice).toMatchObject({ title: 'Queued', text: 'Album 2', sub: 'Album · Max · 1 ahead of it' })
})

test('a skipped download says it is in the library', async () => {
  stubApi({ '/api/downloads': new Reply(201, download(2, { status: 'skipped' })) })
  const s = useDownloads()
  await s.queue({ source: 'qobuz', kind: 'album', id: 'album-2' })
  expect(s.notice).toMatchObject({ title: 'Already in the library', lamp: '' })
  expect(s.deskNotice).toBeNull()
})

test('a refused download says why', async () => {
  stubApi({ '/api/downloads': new Reply(422, { error: 'unknown or disabled source' }) })
  const s = useDownloads()
  expect(await s.queue({ source: 'x', kind: 'album', id: '1' }, { title: 'Album' })).toBeNull()
  expect(s.notice).toMatchObject({ lamp: 'bad', to: null, sub: 'unknown or disabled source' })
  expect(s.deskNotice).toEqual(s.notice)
})

test('what this page saw of a download beats what the search answered', async () => {
  stubApi(lists([download(1, { item_id: 'a', status: 'running', tracks_done: 1, tracks_total: 4 })], [download(0, { item_id: 'b', status: 'canceled' })]))
  const s = useDownloads()
  await s.load()
  const ref = (id: string) => ({ source: 'qobuz', kind: 'album' as const, id })
  expect(s.liveStatus(ref('a'), { state: 'queued' })).toMatchObject({ state: 'running', tracks_done: 1, tracks_total: 4 })
  expect(s.liveStatus(ref('b'), { state: 'queued' })).toBeUndefined()
  expect(s.liveStatus(ref('b'), { state: 'in_library' })).toEqual({ state: 'in_library' })
  expect(s.liveStatus(ref('c'), { state: 'failed' })).toEqual({ state: 'failed' })
})

test.each(['failed', 'partial', 'canceled'] as const)('a %s repeat keeps a download completed while Search stayed open', async (status) => {
  const s = useDownloads()
  const ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  s.items[1] = download(1, { item_id: 'a', status: 'done' })
  expect(s.liveStatus(ref)?.state).toBe('in_library')
  stubApi({ '/api/downloads': new Reply(201, download(2, { item_id: 'a', status: 'running' })) })
  await s.queue(ref, { force: true })
  expect(s.liveStatus(ref)?.state).toBe('running')
  s.items[2]!.status = status
  expect(s.liveStatus(ref)?.state).toBe('in_library')
})

test.each(['done', 'skipped'] as const)('a deleted %s release has no library badge', (status) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  s.items[1] = download(1, { item_id: 'a', status, in_library: false })
  expect(s.liveStatus(ref)).toBeUndefined()
})

test.each(['failed', 'partial', 'canceled'] as const)('a %s older retry uses confirmed membership over a stale child failure', (status) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const child = { state: 'failed' as const, download_id: 4 }
  expect(s.liveStatus(ref, child)).toEqual(child)
  s.items[1] = download(1, { item_id: 'a', status: 'failed' })
  s.applyEvent(event(1))
  s.items[1] = download(1, { item_id: 'a', status, in_library: true })
  expect(s.liveStatus(ref, child)?.state).toBe('in_library')
  s.items[1]!.in_library = false
  expect(s.liveStatus(ref, child)?.state).toBe(status === 'canceled' ? undefined : status)
})

test('reconnect refreshes a finished retry outside the first history page', async () => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const child = { state: 'failed' as const, download_id: 4 }
  s.liveStatus(ref, child)
  stubApi(lists([download(1, { item_id: 'a', status: 'running' })]))
  await s.load()
  stubApi({
    ...lists([], [download(70, { status: 'done' })], 70),
    '/api/downloads/1': { ...download(1, { item_id: 'a', status: 'done', in_library: true }), tracks: [], children: [], provenance_path: '' },
  })
  await s.load()
  expect(s.liveStatus(ref, child)?.state).toBe('in_library')
  expect(s.history.map(d => d.id)).toEqual([70])
  stubApi({
    ...lists([], [download(70, { status: 'done' })], 70),
    '/api/downloads/1': { ...download(1, { item_id: 'a', status: 'done', in_library: false }), tracks: [], children: [] },
  })
  await s.load()
  expect(s.liveStatus(ref, child)).toBeUndefined()
})

test.each(['failed', 'canceled', 'done'] as const)('loading older %s history preserves a newer catalog result', (status) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const child = { state: 'partial' as const, download_id: 60 }
  expect(s.liveStatus(ref, child)).toEqual(child)
  s.items[1] = download(1, { item_id: 'a', status, in_library: false })
  expect(s.liveStatus(ref, child)).toEqual(child)
})

test('fresh catalog absence and same-ID partial supersede cached membership', () => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  s.items[1] = download(1, { item_id: 'a', status: 'done', in_library: true })
  expect(s.liveStatus(ref, undefined, ref)).toBeUndefined()
  const partial = { state: 'partial' as const, download_id: 1 }
  expect(s.liveStatus(ref, partial)).toEqual(partial)
  s.items[1]!.in_library = false
  expect(s.liveStatus(ref, partial)).toEqual(partial)
})

test('a delayed queue response cannot overwrite a completed download', async () => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  let respond!: (v: unknown) => void
  stubApi({
    '/api/downloads/1': { ...download(1, { item_id: 'a', status: 'done', in_library: true }), tracks: [], children: [] },
    '/api/downloads': () => new Promise(resolve => { respond = resolve }),
  })
  const queued = s.queue(ref, { force: true })
  s.applyEvent(event(1, { status: 'done' }))
  await flushPromises()
  respond(download(1, { item_id: 'a', status: 'queued' }))
  await queued
  expect(s.items[1]?.status).toBe('done')
})

test('completion while reconnect waits for history supersedes the active list', async () => {
  const s = useDownloads()
  let respond!: (v: unknown) => void
  stubApi({
    ...lists([download(1, { status: 'running' })]),
    '/api/downloads?status=done,': () => new Promise(resolve => { respond = resolve }),
    '/api/downloads/1': { ...download(1, { status: 'done', in_library: true }), tracks: [], children: [] },
  })
  const reload = s.load()
  await flushPromises()
  s.applyEvent(event(1, { status: 'done' }))
  await flushPromises()
  respond(list([]))
  await reload
  expect(s.items[1]?.status).toBe('done')
})

test('a terminal event supersedes a delayed running response and announces once', async () => {
  useSettings().notices = 'all'
  let finish!: (v: unknown) => void
  let reads = 0
  stubApi({ '/api/downloads/1': () => ++reads === 1 ? new Promise(resolve => { finish = resolve }) :
    { ...download(1, { status: 'done', title: 'Finished' }), tracks: [], children: [], provenance_path: '' } })
  const s = useDownloads()
  s.applyEvent(event(1))
  s.applyEvent(event(1, { status: 'done' }))
  await flushPromises()
  finish(download(1, { status: 'running' }))
  await flushPromises()
  expect(reads).toBe(2)
  expect(s.items[1]?.status).toBe('done')
  expect(s.notice?.text).toBe('Finished')
})

test('a fresh partial catalog result supersedes the older completed release', () => {
  const s = useDownloads()
  s.items[1] = download(1, { item_id: 'a', status: 'done', in_library: true })
  const ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const partial = { state: 'partial' as const, download_id: 2, tracks_unavailable: 1 }
  expect(s.liveStatus(ref, partial)).toEqual(partial)
  s.items[2] = download(2, { item_id: 'a', status: 'partial', tracks_unavailable: 1 })
  expect(s.liveStatus(ref, partial)).toMatchObject(partial)
  s.items[2]!.status = 'failed'
  expect(s.liveStatus(ref, partial)?.state).toBe('failed')
  for (const status of ['failed', 'partial', 'canceled', 'done'] as const) {
    s.items[3] = download(3, { item_id: 'a', status })
    expect(s.liveStatus(ref, partial)?.state).toBe(status === 'done' ? 'in_library' : status === 'canceled' ? undefined : status)
  }
})

test('an ordinary download after replacement never inherits old library membership', () => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  s.items[1] = download(1, { item_id: 'a', status: 'done' })
  s.items[2] = download(2, { item_id: 'a', status: 'partial' })
  s.items[3] = download(3, { item_id: 'a', status: 'running' })
  const panel = s.liveStatus(ref)
  s.items[3]!.status = 'failed'
  expect(s.liveStatus(ref, panel)?.state).toBe('failed')
  s.items[3]!.status = 'canceled'
  expect(s.liveStatus(ref, panel)).toBeUndefined()
  expect(s.liveStatus(ref)).toBeUndefined()
})

test('an accepted ordinary request invalidates an old library badge after replacement', async () => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const old = { state: 'in_library' as const, download_id: 1 }
  expect(s.liveStatus(ref, old)).toEqual(old)
  s.items[2] = download(2, { item_id: 'a', status: 'partial' })
  stubApi({ '/api/downloads': new Reply(201, download(3, { item_id: 'a', status: 'queued' })) })
  await s.queue(ref)
  s.items[3]!.status = 'failed'
  expect(s.liveStatus(ref, old)?.state).toBe('failed')
  expect(s.liveStatus(ref, { state: 'partial', download_id: 2 })?.state).toBe('failed')
})

test.each(['canceled', 'failed', 'partial'] as const)('a newer Download all result survives a %s standalone request', async (status) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  stubApi({ '/api/downloads': new Reply(201, download(1, { item_id: 'a', status: 'queued' })) })
  await s.queue(ref)
  s.items[1]!.status = status
  const child = { state: 'in_library' as const, download_id: 3 }
  expect(s.liveStatus(ref, child)).toEqual(child)
})

test.each([true, false])('canceling an older retry keeps Download all membership with event first %s', async (eventFirst) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const queued = download(1, { item_id: 'a', status: 'queued' })
  stubApi({
    '/api/downloads': new Reply(201, queued),
    '/api/downloads/1/cancel': { ...queued, status: 'canceled' },
    '/api/downloads/1/retry': { ...queued, in_library: true },
  })
  await s.queue(ref)
  await s.cancel(1)
  const child = { state: 'in_library' as const, download_id: 3 }
  expect(s.liveStatus(ref, child)).toEqual(child)
  const retry = s.retry(1)
  if (eventFirst) s.applyEvent(event(1, { status: 'queued' }))
  await retry
  if (!eventFirst) s.applyEvent(event(1, { status: 'queued' }))
  await s.cancel(1)
  expect(s.liveStatus(ref, child)?.state).toBe('in_library')
  expect(s.liveStatus(ref)?.state).toBe('in_library')
})

test('a retried child can restore library membership with an older ID', async () => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  stubApi({ '/api/downloads': new Reply(201, download(3, { item_id: 'a', status: 'queued' })) })
  await s.queue(ref)
  s.items[3]!.status = 'canceled'
  const child = { state: 'in_library' as const, download_id: 2 }
  expect(s.liveStatus(ref, child)).toEqual(child)
  s.items[3] = { ...s.items[3]! }
  expect(s.liveStatus(ref, child)).toEqual(child)
})

test.each([true, false])('a partial replacement uses current membership (%s)', async (present) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const old = { state: 'in_library' as const, download_id: 1 }
  expect(s.liveStatus(ref, old)).toEqual(old)
  stubApi({ '/api/downloads': new Reply(201, download(2, { item_id: 'a', status: 'queued' })) })
  await s.queue(ref, { force: true })
  const partial = download(2, { item_id: 'a', status: 'partial' })
  stubApi({
    ...lists([], [partial]),
    '/api/downloads/2': { ...partial, in_library: present, tracks: [], children: [], provenance_path: '' },
    '/api/downloads/2/retry': { ...partial, status: 'queued' },
    '/api/downloads/2/cancel': { ...partial, status: 'canceled' },
  })
  await s.loadDetail(2)
  s.closeDetail(2)
  expect(s.liveStatus(ref, old)?.state).toBe(present ? 'in_library' : 'partial')
  await s.load()
  expect(s.liveStatus(ref, old)?.state).toBe(present ? 'in_library' : 'partial')
  await s.retry(2)
  await s.cancel(2)
  expect(s.liveStatus(ref, old)?.state).toBe(present ? 'in_library' : undefined)
  expect(s.liveStatus(ref)?.state).toBe(present ? 'in_library' : undefined)
})

test.each([[true, true], [true, false], [false, true], [false, false]])('canceling an older retry preserves membership %s with event first %s', async (present, eventFirst) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const old = { state: 'in_library' as const, download_id: 1 }
  s.liveStatus(ref, old)
  const failed = download(2, { item_id: 'a', status: 'failed' })
  const replacement = download(3, { item_id: 'a', status: present ? 'done' : 'partial' })
  stubApi({ '/api/downloads': new Reply(201, failed) })
  await s.queue(ref, { force: !present })
  stubApi({
    ...lists([], [{ ...replacement, in_library: present ? undefined : false }, failed]),
    '/api/downloads/2/retry': { ...failed, status: 'queued' },
    '/api/downloads/2/cancel': { ...failed, status: 'canceled', finished_at: '2026-01-02T00:00:00Z' },
  })
  await s.load()
  expect(s.liveStatus(ref, old)?.state).toBe(present ? 'in_library' : 'partial')
  const retry = s.retry(2)
  if (eventFirst) s.applyEvent(event(2, { status: 'queued' }))
  await retry
  if (!eventFirst) s.applyEvent(event(2, { status: 'queued' }))
  await s.cancel(2)
  expect(s.liveStatus(ref, old)?.state).toBe(present ? 'in_library' : undefined)
  expect(s.liveStatus(ref)?.state).toBe(present ? 'in_library' : undefined)
})

test.each([true, false])('cancel after reloading an active older retry keeps membership (%s)', async (present) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const active = download(1, { item_id: 'a', status: 'running', in_library: present })
  const newer = download(2, { item_id: 'a', status: present ? 'done' : 'partial', finished_at: '2026-01-01T00:00:00Z' })
  stubApi({
    ...lists([active], [newer]),
    '/api/downloads/1/cancel': download(1, { item_id: 'a', status: 'canceled', finished_at: '2026-01-02T00:00:00Z' }),
  })
  await s.load()
  const running = s.liveStatus(ref)
  expect(running?.state).toBe('running')
  await s.cancel(1)
  expect(s.liveStatus(ref, running)?.state).toBe(present ? 'in_library' : undefined)
})

test.each([true, false])('a cross-tab retry supersedes a newer Download all failure (cached %s)', async (cached) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const child = { state: 'failed' as const, download_id: 3 }
  if (cached) s.items[1] = download(1, { item_id: 'a', status: 'failed', finished_at: '2026-01-01T00:00:00Z' })
  let status: DownloadStatus = 'queued'
  stubApi({ '/api/downloads/1': () => ({ ...download(1, { item_id: 'a', status }), tracks: [], children: [], provenance_path: '' }) })
  expect(s.liveStatus(ref, child)).toEqual(child)
  s.applyEvent(event(1, { status: 'queued' }))
  await flushPromises()
  s.applyEvent(event(1))
  expect(s.liveStatus(ref, child)?.state).toBe('running')
  expect(s.items[1]?.finished_at).toBeNull()
  status = 'done'
  s.applyEvent(event(1, { status: 'done' }))
  await flushPromises()
  expect(s.liveStatus(ref, child)?.state).toBe('in_library')
})

test.each([true, false])('reconnect discovers a cross-tab retry (still active %s)', async (active) => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const child = { state: 'failed' as const, download_id: 3 }
  const done = download(1, { item_id: 'a', status: 'done' })
  expect(s.liveStatus(ref, child)).toEqual(child)
  stubApi({
    ...lists(active ? [{ ...done, status: 'running', in_library: false }] : [], active ? [] : [{ ...done, in_library: true }]),
    '/api/downloads/1': { ...done, in_library: true, tracks: [], children: [], provenance_path: '' },
  })
  await s.load()
  if (active) {
    expect(s.liveStatus(ref, child)?.state).toBe('running')
    s.applyEvent(event(1, { status: 'done' }))
    await flushPromises()
  }
  expect(s.liveStatus(ref, child)?.state).toBe('in_library')
  await s.loadDetail(1)
  s.closeDetail(1)
  expect(s.liveStatus(ref, child)?.state).toBe('in_library')
})

test('retrying an older download takes precedence over a later failure', async () => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  s.items[2] = download(2, { item_id: 'a', status: 'partial' })
  s.items[3] = download(3, { item_id: 'a', status: 'failed', finished_at: '2026-01-01T10:00:00Z' })
  const failed = s.liveStatus(ref)
  stubApi({ '/api/downloads/2/retry': download(2, { item_id: 'a', status: 'queued' }) })
  await s.retry(2)
  expect(s.liveStatus(ref, failed)?.state).toBe('queued')
  s.items[2]!.status = 'running'
  expect(s.liveStatus(ref, failed)?.state).toBe('running')
  s.items[2]!.status = 'done'
  s.items[2]!.finished_at = '2026-01-01T10:01:00Z'
  expect(s.liveStatus(ref, failed)?.state).toBe('in_library')
  delete s.items[3]
  expect(s.liveStatus(ref, failed)?.state).toBe('in_library')
})

test.each(['failed', 'canceled'] as const)('an album opened during a %s repeat remembers an imported item', async (status) => {
  const ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  stubApi({ '/api/downloads': new Reply(201, download(2, { item_id: 'a', status: 'queued' })) })
  const s = useDownloads()
  await s.queue(ref, { force: true })
  const queued = s.liveStatus(ref)
  expect(queued?.state).toBe('queued')
  s.items[2]!.status = status
  expect(s.liveStatus(ref, queued)?.state).toBe('in_library')
})

test('a finished download reads as in the library', async () => {
  stubApi(lists([], [download(1, { item_id: 'a', status: 'done' }), download(2, { item_id: 'b', status: 'skipped' })]))
  const s = useDownloads()
  await s.load()
  expect(s.liveStatus({ source: 'qobuz', kind: 'album', id: 'a' })?.state).toBe('in_library')
  expect(s.liveStatus({ source: 'qobuz', kind: 'album', id: 'b' })?.state).toBe('in_library')
})

test('an open download reads its tracks again, at most once a second', async () => {
  vi.useFakeTimers()
  const detail = { ...download(1, { status: 'running' }), tracks: [], children: [], provenance_path: '' }
  const calls = stubApi({ ...lists([download(1, { status: 'running' })]), '/api/downloads/1': detail })
  const s = useDownloads()
  await s.load()
  await s.loadDetail(1)
  const reads = () => calls.filter((c) => c.url === '/api/downloads/1').length
  expect(reads()).toBe(1)
  s.applyEvent(event(1))
  s.applyEvent(event(1))
  s.applyEvent(event(1))
  await vi.advanceTimersByTimeAsync(1100)
  expect(reads()).toBe(2)
})

// ended loads one running download, then has it end as `status`.
async function ended(level: NoticeLevel, status: DownloadStatus, over: Partial<Download> = {}) {
  useSettings().notices = level
  const final = download(1, { status, tracks_done: 11, tracks_total: 12, error: status === 'failed' ? 'Qobuz returned 401' : '', ...over })
  stubApi({ ...lists([download(1, { status: 'running' })]), '/api/downloads/1': { ...final, tracks: [], children: [], provenance_path: '' } })
  const s = useDownloads()
  await s.load()
  s.applyEvent(event(1, { status, parent_id: final.parent_id }))
  await flushPromises()
  return s
}

test.each<[NoticeLevel, DownloadStatus, string | null]>([
  ['off', 'done', null],
  ['off', 'failed', null],
  ['off', 'partial', null],
  ['failures', 'done', null],
  ['failures', 'failed', 'Failed'],
  ['failures', 'partial', 'Done with errors'],
  ['all', 'done', 'Downloaded'],
  ['all', 'failed', 'Failed'],
  ['all', 'partial', 'Done with errors'],
  ['all', 'canceled', null],
  ['all', 'skipped', null],
])('with notices at %s, a download ending %s shows %s', async (level, status, title) => {
  const s = await ended(level, status)
  expect(s.notice?.title ?? null).toBe(title)
})

test('a notice says why and links to its download', async () => {
  expect((await ended('failures', 'failed')).notice).toMatchObject({ text: 'Album 1', sub: 'Qobuz returned 401', lamp: 'bad', to: '/downloads/1' })
})

test('a partial download counts its tracks', async () => {
  expect((await ended('failures', 'partial')).notice).toMatchObject({ title: 'Done with errors', sub: '11 of 12 tracks', lamp: 'warn' })
  expect(
    (await ended('failures', 'partial', { tracks_done: 5, tracks_total: 50, tracks_failed: 0, tracks_unavailable: 45 })).notice,
  ).toMatchObject({ title: 'Incomplete', sub: '5 of 50 tracks · 45 unavailable', lamp: 'warn' })
  expect(
    (await ended('failures', 'partial', { tracks_done: 4, tracks_total: 50, tracks_failed: 1, tracks_unavailable: 45 })).notice,
  ).toMatchObject({ title: 'Done with errors', sub: '4 of 50 tracks · 1 failed · 45 unavailable', lamp: 'warn' })
  const withErr = await ended('failures', 'partial', {
    tracks_done: 5,
    tracks_total: 50,
    tracks_failed: 0,
    tracks_unavailable: 45,
    error: 'amdl exited with code 1',
  })
  expect(withErr.notice).toMatchObject({ title: 'Done with errors', sub: '5 of 50 tracks · 45 unavailable', lamp: 'warn' })
  expect(withErr.liveStatus({ source: 'qobuz', kind: 'album', id: 'album-1' })).toMatchObject({
    state: 'partial',
    tracks_unavailable: 45,
    error: 'amdl exited with code 1',
  })
})

test('a result reaches the desktop', async () => {
  expect((await ended('all', 'done')).deskNotice).toMatchObject({ title: 'Downloaded', lamp: 'ok' })
})

test('reading lists that hold ended downloads shows no notice', async () => {
  useSettings().notices = 'all'
  stubApi(lists([], [download(1, { status: 'failed' }), download(2, { status: 'done' })]))
  const s = useDownloads()
  await s.load()
  expect(s.notice).toBeNull()
})

test('a repeated final event shows no second notice', async () => {
  const s = await ended('all', 'failed')
  s.notice = null
  s.applyEvent(event(1, { status: 'failed' }))
  await flushPromises()
  expect(s.notice).toBeNull()
})

test('a retry that ends shows a notice again', async () => {
  const s = await ended('failures', 'failed')
  s.notice = null
  s.applyEvent(event(1, { status: 'running' }))
  s.applyEvent(event(1, { status: 'failed' }))
  await flushPromises()
  expect(useDownloads().notice?.title).toBe('Failed')
})

test('a download from the bot that this page never listed still shows', async () => {
  useSettings().notices = 'failures'
  stubApi({ ...lists([]), '/api/downloads/9': { ...download(9, { status: 'failed', error: 'no' }), tracks: [], children: [], provenance_path: '' } })
  const s = useDownloads()
  await s.load()
  s.applyEvent(event(9, { status: 'failed' }))
  s.applyEvent(event(9, { status: 'failed' }))
  await flushPromises()
  expect(s.notice).toMatchObject({ title: 'Failed', text: 'Album 9' })
})

test('an album of an artist shows no notice of its own', async () => {
  useSettings().notices = 'all'
  stubApi(lists([]))
  const s = useDownloads()
  await s.load()
  s.applyEvent(event(5, { parent_id: 4, status: 'failed' }))
  await flushPromises()
  expect(s.notice).toBeNull()
})

test('404 disables downloads cleanly and stops after one probe, while 500 keeps enabled unset', async () => {
  const calls = stubApi({ '/api/downloads': new Reply(404, { error: 'Not Found' }) })
  const s = useDownloads()
  await s.detect()
  expect(s.enabled).toBe(false)
  expect(s.detectError).toBe('')
  expect(calls).toHaveLength(1)

  setActivePinia(createPinia())
  stubApi({ '/api/downloads': new Reply(500, { error: 'boom' }) })
  const s2 = useDownloads()
  await s2.detect()
  expect(s2.enabled).toBeNull()
  expect(s2.detectError).toBe('boom')
})

test('a missing open download detail during reload does not disable downloads', async () => {
  const detail = { ...download(9), tracks: [], children: [], provenance_path: '' }
  stubApi({ ...lists([download(1)]), '/api/downloads/9': detail })
  const s = useDownloads()
  await s.load()
  await s.loadDetail(9)
  expect(s.details[9]).toBeDefined()

  stubApi({ ...lists([download(1)]), '/api/downloads/9': new Reply(404, { error: 'no such download' }) })
  await s.load()
  expect(s.enabled).toBe(true)
  expect(s.items[1]?.title).toBe('Album 1')
  expect(s.details[9]).toBeUndefined()
  expect(s.detailErrors[9]).toBe('no such download')
  s.closeDetail(9)
  expect(s.detailErrors[9]).toBeUndefined()
})

test('active list 200 followed by history 500 still marks downloads enabled, keeps active items, and separates loadError', async () => {
  stubApi({
    '/api/downloads?status=queued': list([download(1, { status: 'running', title: 'Live Album' })]),
    '/api/downloads?status=done': new Reply(500, { error: 'history broken' }),
    '/api/downloads?status=failed': list([]),
  })
  const s = useDownloads()
  await s.detect()
  expect(s.enabled).toBe(true)
  expect(s.detectError).toBe('')
  expect(s.loadError).toBe('history broken')
  expect(s.items[1]?.title).toBe('Live Album')
})

test('stale loadDetail response cannot overwrite a newer reload or repopulate after disabling', async () => {
  let resolveOld!: (v: unknown) => void
  let detailCalls = 0
  stubApi({
    ...lists([download(9, { status: 'running', title: 'Old' })]),
    '/api/downloads/9': () => {
      detailCalls++
      if (detailCalls === 1) {
        return new Promise((r) => {
          resolveOld = r
        })
      }
      return { ...download(9, { status: 'done', title: 'New' }), tracks: [], children: [], provenance_path: '' }
    },
  })
  const s = useDownloads()
  await s.load()
  const oldReq = s.loadDetail(9)
  const newReq = s.loadDetail(9)
  await newReq
  expect(s.details[9]?.status).toBe('done')
  expect(s.items[9]?.title).toBe('New')

  resolveOld({ ...download(9, { status: 'running', title: 'Old' }), tracks: [], children: [], provenance_path: '' })
  await oldReq
  expect(s.details[9]?.status).toBe('done')
  expect(s.items[9]?.title).toBe('New')

  // Late detail response arriving after markDisabled must not repopulate state.
  let resolveAfterDisable!: (v: unknown) => void
  stubApi({
    '/api/downloads/9': () =>
      new Promise((r) => {
        resolveAfterDisable = r
      }),
  })
  const pending = s.loadDetail(9)
  s.markDisabled()
  resolveAfterDisable({ ...download(9, { status: 'done', title: 'Ghost' }), tracks: [], children: [], provenance_path: '' })
  await pending
  expect(s.enabled).toBe(false)
  expect(s.details[9]).toBeUndefined()
  expect(s.items[9]).toBeUndefined()
})

test('a reload while an initial loadDetail is pending refreshes the open download and stale 404s do not erase newer details', async () => {
  let resolveInitial!: (v: unknown) => void
  let detailCalls = 0
  stubApi({
    ...lists([download(9, { status: 'running', title: 'Initial' })]),
    '/api/downloads/9': () => {
      detailCalls++
      if (detailCalls === 1) {
        return new Promise((r) => {
          resolveInitial = r
        })
      }
      return { ...download(9, { status: 'done', title: 'Refreshed' }), tracks: [], children: [], provenance_path: '' }
    },
  })
  const s = useDownloads()
  await s.load()

  // First open hangs while a reconnect reload runs; the reload must refresh open ID 9.
  const initial = s.loadDetail(9)
  await s.load()
  expect(s.details[9]?.title).toBe('Refreshed')

  resolveInitial({ ...download(9, { status: 'running', title: 'Initial' }), tracks: [], children: [], provenance_path: '' })
  await initial
  expect(s.details[9]?.title).toBe('Refreshed')

  // A slow reload detail refresh returning 404 must not erase a newer successful loadDetail.
  let resolveSlow404!: (v: unknown) => void
  let refreshCalls = 0
  stubApi({
    ...lists([download(9, { status: 'done', title: 'Refreshed' })]),
    '/api/downloads/9': () => {
      refreshCalls++
      if (refreshCalls === 1) {
        return new Promise((r) => {
          resolveSlow404 = r
        })
      }
      return { ...download(9, { status: 'done', title: 'Latest' }), tracks: [], children: [], provenance_path: '' }
    },
  })
  const slowReload = s.load()
  await flushPromises()
  await s.loadDetail(9)
  expect(s.details[9]?.title).toBe('Latest')

  resolveSlow404(new Reply(404, { error: 'no such download' }))
  await slowReload
  expect(s.details[9]?.title).toBe('Latest')
  expect(s.detailErrors[9]).toBeUndefined()
})

test('a pending fetchUnknown from an event before disabling cannot repopulate items or publish a notice', async () => {
  useSettings().notices = 'all'
  let resolveUnknown!: (v: unknown) => void
  stubApi({
    ...lists([]),
    '/api/downloads/42': () =>
      new Promise((r) => {
        resolveUnknown = r
      }),
  })
  const s = useDownloads()
  await s.load()
  s.applyEvent(event(42, { status: 'done' }))
  s.markDisabled()

  resolveUnknown({ ...download(42, { status: 'done', title: 'Ghost Album' }), tracks: [], children: [], provenance_path: '' })
  await flushPromises()
  expect(s.enabled).toBe(false)
  expect(s.items[42]).toBeUndefined()
  expect(s.notice).toBeNull()
})

test('a completion event after reconnect still reads and announces while an older pending fetchUnknown is in flight', async () => {
  useSettings().notices = 'all'
  let resolveOld!: (v: unknown) => void
  let detailCalls = 0
  stubApi({
    ...lists([]),
    '/api/downloads/42': () => {
      detailCalls++
      if (detailCalls === 1) {
        return new Promise((r) => {
          resolveOld = r
        })
      }
      if (detailCalls === 2) return { ...download(42, { status: 'running' }), tracks: [], children: [] }
      return { ...download(42, { status: 'done', title: 'Fresh Album' }), tracks: [], children: [], provenance_path: '' }
    },
  })
  const s = useDownloads()
  await s.load()

  // Initial running event for an unknown ID leaves an older fetchUnknown pending.
  s.applyEvent(event(42, { status: 'running' }))
  expect(detailCalls).toBe(1)

  // Reconnect advances the load generation while the older read is still pending.
  await s.load()

  // A completion event in the new generation must still fetch and announce.
  s.applyEvent(event(42, { status: 'done' }))
  await flushPromises()
  expect(detailCalls).toBe(3)
  expect(s.items[42]?.title).toBe('Fresh Album')
  expect(s.notice).toMatchObject({ title: 'Downloaded', text: 'Fresh Album' })

  resolveOld({ ...download(42, { status: 'running', title: 'Stale Album' }), tracks: [], children: [], provenance_path: '' })
  await flushPromises()
  expect(s.items[42]?.title).toBe('Fresh Album')
})

test('concurrent detect calls share one in-flight probe and stale loads cannot clobber newer state', async () => {
  let resolveFirst!: (value: unknown) => void
  let activeCalls = 0
  const calls = stubApi({
    '/api/downloads?status=queued': () => {
      activeCalls++
      if (activeCalls === 1) {
        return new Promise((r) => {
          resolveFirst = r
        })
      }
      return list([download(2, { title: 'Newer' })])
    },
    '/api/downloads?status=done': list([]),
    '/api/downloads?status=failed': list([]),
  })
  const s = useDownloads()
  const p1 = s.detect()
  const p2 = s.detect()
  expect(s.detecting).toBe(true)
  expect(activeCalls).toBe(1)

  // A forced reload supersedes the slow first probe.
  const p3 = s.detect(true)
  await p3
  expect(s.enabled).toBe(true)
  expect(s.items[2]?.title).toBe('Newer')
  expect(s.detecting).toBe(false)

  // Late 404 from the superseded probe must not flip enabled or wipe items.
  resolveFirst(new Reply(404, { error: 'Not Found' }))
  await Promise.all([p1, p2])
  expect(s.enabled).toBe(true)
  expect(s.items[2]?.title).toBe('Newer')
  expect(calls.filter((c) => c.url.startsWith('/api/downloads?status=queued'))).toHaveLength(2)
})

test.each(['done', 'running'] as const)('a queue response preserves %s loaded on reconnect', async status => {
  const s = useDownloads()
  let respond!: (v: unknown) => void
  const row = download(1, { status, tracks_done: 3 })
  stubApi({
    ...lists(status === 'running' ? [row] : [], status === 'done' ? [row] : []),
    '/api/downloads': () => new Promise(resolve => { respond = resolve }),
  })
  const post = s.queue({ source: 'qobuz', kind: 'album', id: 'a' }, { force: true })
  await s.load()
  respond(download(1, { status: 'queued' }))
  await post
  expect(s.items[1]).toMatchObject({ status, tracks_done: 3 })
  expect(s.notice?.title).toBe(status === 'running' ? 'Queued' : undefined)
})

test('retry response preserves running progress', async () => {
  const s = useDownloads()
  s.items[1] = download(1, { status: 'failed' })
  stubApi({ '/api/downloads/1/retry': download(1, { status: 'queued' }) })
  const retry = s.retry(1)
  s.applyEvent(event(1, { status: 'running', tracks_done: 2 }))
  await retry
  expect(s.items[1]).toMatchObject({ status: 'running', tracks_done: 2 })
})

test('history requested before a catalog result cannot erase library membership', async () => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const known = { state: 'in_library' as const }
  stubApi(lists([], [download(1, { item_id: 'a', status: 'failed', in_library: false })]))
  const loading = s.load()
  s.liveStatus(ref, known)
  await loading
  expect(s.liveStatus(ref, known)).toEqual(known)
})

test.each(['running', 'done'] as const)('a %s event before the queue response survives a slow detail read', async status => {
  const s = useDownloads()
  let respond!: (v: unknown) => void
  stubApi({
    '/api/downloads': download(1, { status: 'queued' }),
    '/api/downloads/1': () => new Promise(resolve => { respond = resolve }),
  })
  const post = s.queue({ source: 'qobuz', kind: 'album', id: 'album-1' }, { force: true })
  s.applyEvent(event(1, { status, tracks_done: 3 }))
  await post
  expect(s.items[1]).toMatchObject({ status, tracks_done: 3 })
  expect(s.deskNotice?.title).toBe(status === 'running' ? 'Queued' : undefined)
  respond({ ...download(1, { status, tracks_done: 3 }), tracks: [], children: [] })
  await flushPromises()
  expect(s.items[1]).toMatchObject({ status, tracks_done: 3 })
})

test('an off-page reconnect read cannot replace a live retry', async () => {
  const s = useDownloads()
  let respond!: (v: unknown) => void
  const canceled = download(1, { status: 'canceled', in_library: true })
  stubApi({
    ...lists([], [download(70, { status: 'done' })], 70),
    '/api/downloads': download(1, { status: 'queued' }),
    '/api/downloads/1/cancel': canceled,
    '/api/downloads/1': () => new Promise(resolve => { respond = resolve }),
  })
  const ref = { source: 'qobuz', kind: 'album' as const, id: 'album-1' }
  await s.queue(ref, { force: true })
  await s.cancel(1)
  const reload = s.load()
  await flushPromises()
  s.applyEvent(event(1, { status: 'queued' }))
  s.applyEvent(event(1, { tracks_done: 2 }))
  respond({ ...canceled, tracks: [], children: [] })
  await reload
  expect(s.liveStatus(ref)).toMatchObject({ state: 'running', tracks_done: 2 })
})

test.each(['running', 'done'] as const)('a delayed retry response respects %s from reconnect', async status => {
  const s = useDownloads()
  s.items[1] = download(1, { status: 'failed' })
  let respond!: (v: unknown) => void
  const row = download(1, { status, tracks_done: 3 })
  stubApi({
    ...lists(status === 'running' ? [row] : [], status === 'done' ? [row] : []),
    '/api/downloads/1/retry': () => new Promise(resolve => { respond = resolve }),
  })
  const retry = s.retry(1)
  await s.load()
  respond(download(1, { status: 'queued' }))
  await retry
  expect(s.items[1]).toMatchObject({ status, tracks_done: 3 })
})

test('a later history page requested before a catalog result preserves current membership', async () => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'a' }
  const known = { state: 'in_library' as const }
  stubApi(lists([], [], 60))
  await s.load()
  stubApi(lists([], [download(1, { item_id: 'a', status: 'failed', in_library: false })]))
  const loading = s.loadMore()
  s.liveStatus(ref, known)
  await loading
  expect(s.items[1]?.status).toBe('failed')
  expect(s.liveStatus(ref, known)).toEqual(known)
})

test('the first detail response can advance a queued event after the queue response', async () => {
  const s = useDownloads()
  let respond!: (v: unknown) => void
  stubApi({
    '/api/downloads': download(1, { status: 'queued' }),
    '/api/downloads/1': () => new Promise(resolve => { respond = resolve }),
  })
  const post = s.queue({ source: 'qobuz', kind: 'album', id: 'album-1' }, { force: true })
  s.applyEvent(event(1, { status: 'queued' }))
  await post
  respond({ ...download(1, { status: 'running', tracks_done: 3 }), tracks: [], children: [] })
  await flushPromises()
  expect(s.items[1]).toMatchObject({ status: 'running', tracks_done: 3 })
})

test.each(['running', 'canceled'] as const)('a retry after reconnect supersedes an unmatched %s event', async status => {
  const s = useDownloads(), ref = { source: 'qobuz', kind: 'album' as const, id: 'album-1' }
  const old = { ...download(1, { status: 'canceled', in_library: true }), tracks: [], children: [] }
  const held: ((row: unknown) => void)[] = []
  stubApi({
    ...lists([], [download(70, { status: 'done' })], 70),
    '/api/downloads/1': () => held.length < 2 ? new Promise(resolve => held.push(resolve))
      : { ...download(1, { status: 'queued' }), tracks: [], children: [] },
  })
  s.applyEvent(event(1, { status }))
  const reload = s.load()
  await flushPromises()
  expect(held).toHaveLength(2)
  s.applyEvent(event(1, { status: 'queued' }))
  s.applyEvent(event(1, { tracks_done: 2 }))
  held[1]!(old)
  await reload
  held[0]!(old)
  await flushPromises()
  expect(s.liveStatus(ref)).toMatchObject({ state: 'running', tracks_done: 2 })
})

test('reconnect finds a completed off-page retry before its POST returns', async () => {
  const s = useDownloads()
  const page = lists([], [download(70, { status: 'done' })], 70)
  stubApi({ ...page, '/api/downloads?status=failed': list([download(1, { status: 'failed' })]) })
  await s.load()
  expect(s.items[1]?.status).toBe('failed')
  let respond!: (v: unknown) => void
  stubApi({
    ...page,
    '/api/downloads/1/retry': () => new Promise(resolve => { respond = resolve }),
    '/api/downloads/1': { ...download(1, { status: 'done', in_library: true }), tracks: [], children: [] },
  })
  const retry = s.retry(1)
  await s.load()
  respond(download(1, { status: 'queued' }))
  await retry
  expect(s.items[1]?.status).toBe('done')
  expect(s.history.map(d => d.id)).toEqual([70])
})

test('a retry acknowledged during a reconnect rechecks the result after the POST', async () => {
  const s = useDownloads()
  s.items[1] = download(1, { status: 'failed' })
  let respond!: (v: unknown) => void
  let release!: (v: unknown) => void
  stubApi({
    ...lists([], [download(70, { status: 'done' })], 70),
    '/api/downloads?status=queued,running': () => new Promise(resolve => { release = resolve }),
    '/api/downloads/1/retry': () => new Promise(resolve => { respond = resolve }),
    '/api/downloads/1': { ...download(1, { status: 'done', in_library: true }), tracks: [], children: [] },
  })
  const retry = s.retry(1)
  const reload = s.load()
  respond(download(1, { status: 'queued' }))
  await retry
  release(list([]))
  await reload
  expect(s.items[1]?.status).toBe('done')
})

test('a rejected retry does not keep an old history row on reconnect', async () => {
  const s = useDownloads()
  s.items[1] = download(1, { status: 'canceled' })
  const calls = stubApi({
    ...lists([], [download(70, { status: 'done' })], 70),
    '/api/downloads/1/retry': new Reply(409, { error: 'Cannot retry' }),
  })
  await expect(s.retry(1)).rejects.toThrow()
  await s.load()
  expect(s.items[1]).toBeUndefined()
  expect(calls.some(c => c.url === '/api/downloads/1')).toBe(false)
})
