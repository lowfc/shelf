import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { LibraryAlbum, UploadSession } from '../api/types'
import LibraryPage from '../pages/LibraryPage.vue'
import { useInbox } from '../stores/inbox'
import { useLibrary } from '../stores/library'
import { useUpload } from '../stores/upload'
import { stubApi } from '../testing/api'

const mkAlbum = (over: Partial<LibraryAlbum> = {}): LibraryAlbum => ({
  id: 88, folder: 'uploads/Clean Album', title: 'Clean Album', artist: 'A', year: 2020, tracks: 1, quality: 'FLAC',
  duration: 60, size: 64, added_at: '', navidrome_id: 'n88', has_mbid: false, lamp: false, issues: [], source: { id: 'upload', name: 'Upload' }, ...over,
})
const mkSession = (over: Partial<UploadSession> = {}): UploadSession => ({
  id: 's1', state: 'done', folder: 'uploads/Clean Album', folder_name: 'Clean Album', archive: false,
  chunk_bytes: 8 * 1024 * 1024, files: [], skipped: [], warnings: [], audio_files: 1, total_bytes: 64, received_bytes: 64, indexed: true, ...over,
})
const stubLib = (over: Record<string, unknown> = {}) => stubApi({
  '/api/library/albums': { albums: [], total: 0, limit: 100, offset: 0 },
  '/api/library/filters': { albums: 0, issues: 0, no_mbid: 0, kinds: [], folders: [], sources: [], no_source: 0, types: [] },
  '/api/library/index': { indexing: false, ready: true, albums: 0, tracks: 0, read: 0, error: '', upload_dir: 'uploads' },
  ...over,
})
const mkBadDrop = (msg = 'Permission denied') => ({
  types: ['Files'], files: [],
  items: [{ webkitGetAsEntry: () => ({ isFile: false, isDirectory: true, name: 'Restricted', createReader: () => ({ readEntries: (_: unknown, err: (e: unknown) => void) => err(new Error(msg)) }) }), getAsFile: () => null }],
})
async function mountLibrary(width = 1280) {
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width })
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('719px') ? width <= 719 : false, media: q, addEventListener: () => {}, removeEventListener: () => {} }))
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/library', name: 'library', component: LibraryPage },
      { path: '/library/:id', name: 'album', component: LibraryPage },
      { path: '/inbox', name: 'inbox', component: { template: '<div />' } },
    ],
  })
  await router.push('/library'); await router.isReady()
  const w = mount(LibraryPage, { global: { plugins: [router] } })
  await flushPromises()
  return { w, router, store: useUpload() }
}

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => vi.unstubAllGlobals())

test('desktop Upload cap, empty-state button, U shortcut, cover promotion, and collision disable submit', async () => {
  stubLib({ '/api/library/uploads/check': { ok: false, reason: 'exists', error: 'Folder already exists' } })
  const { w, store } = await mountLibrary()
  expect(w.text()).toContain('Upload album')
  expect(w.find('.up-cap').exists()).toBe(true)

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', bubbles: true }))
  await flushPromises()
  expect(w.find('[aria-labelledby="du-t"]').exists()).toBe(true)

  store.pickEntries([
    { file: new File([new Uint8Array(64)], '01.flac'), path: 'Black Dog/01.flac' },
    { file: new File([new Uint8Array(32)], 'Art.jpeg'), path: 'Black Dog/Art.jpeg' },
  ])
  await flushPromises()
  expect(w.text()).toContain('cover.jpg')
  expect(w.text()).toContain('Folder already exists')
  expect(w.find('.up-foot .key.sun').attributes('disabled')).toBeDefined()
  w.unmount()
})

test('phone Upload cap opens /library?upload=1 with Back cap, footer slot, active aria-label, and skipped disclosure', async () => {
  stubLib({ '/api/library/uploads/check': { ok: true, folder: 'uploads/Phone Album' } })
  const { w, router, store } = await mountLibrary(390)
  expect(w.find('.up-cap').attributes('aria-label')).toBe('Upload album')
  store.phase = 'uploading'; await flushPromises()
  expect(w.find('.up-cap').attributes('aria-label')).toBe('Upload album, upload in progress')

  store.reset(); await w.find('.up-cap').trigger('click'); await flushPromises()
  expect(router.currentRoute.value.query.upload).toBe('1')
  expect(w.find('#lu-t').text()).toBe('Upload album')
  expect(w.find('[aria-label="Back to library"]').exists()).toBe(true)

  store.pickEntries([{ file: new File([new Uint8Array(64)], '01.flac'), path: 'Phone Album/01.flac' }])
  await flushPromises(); expect(w.find('.win.slot .key.sun').text()).toBe('Upload')

  store.pickEntries([{ file: new File([new Uint8Array(32)], 'video.mp4'), path: 'Clip/video.mp4' }])
  await flushPromises()
  expect(w.text()).toContain('No supported audio files found')
  expect(w.text()).toContain('Show 1 skipped file')
  w.unmount()
})

test('phone Library title bar sets has-inbox, ellipsizes the filter cap, and keeps Upload and Inbox lamps and labels intact', async () => {
  stubLib({
    '/api/library/index': { indexing: true, ready: true, albums: 1, tracks: 1, read: 1, error: '', upload_dir: 'uploads' },
    '/api/library/filters': { albums: 1, issues: 0, no_mbid: 1, kinds: [], folders: [], sources: [], no_source: 1, types: [] },
  })
  const inbox = useInbox()
  inbox.enabled = false
  const { w, store } = await mountLibrary(390)
  const lib = useLibrary()
  lib.setFilter('no_mbid')
  await flushPromises()

  expect(w.find('section.win').classes()).not.toContain('has-inbox')
  const filterBtn = w.get('.tb .srcbtn')
  expect(filterBtn.attributes('aria-label')).toBe('Filter: No MusicBrainz ID')
  expect(filterBtn.find('.ell.name').text()).toBe('No MusicBrainz ID')
  expect(filterBtn.find('svg.chev').exists()).toBe(true)
  expect(w.find('.tb > .led.run.blink').exists()).toBe(true)
  expect(w.find('.inbox-cap').exists()).toBe(false)

  inbox.enabled = true
  inbox.info = { pending: 3, changes_requested: 0, connections: 1, accounts: 'none', can_create_connections: false }
  store.phase = 'uploading'
  await flushPromises()

  expect(w.find('section.win').classes()).toContain('has-inbox')
  expect(w.get('.tb #lib-t').text()).toBe('Library')
  expect(w.get('.up-cap .up-lbl').text()).toBe('Upload')
  expect(w.find('.up-cap svg.i').exists()).toBe(true)
  expect(w.get('.up-cap').attributes('aria-label')).toBe('Upload album, upload in progress')
  expect(w.find('.up-cap .led.run.blink').exists()).toBe(true)
  expect(w.find('.inbox-cap .led').exists()).toBe(true)
  expect(w.find('.inbox-cap .sr').text()).toContain('3 proposals to review')
  w.unmount()
})

test('single-album upload auto-opens only when modal is open without warnings', async () => {
  const album = mkAlbum()
  stubLib({
    '/api/library/albums/88': { ...album, tracks: [], stale: false },
    '/api/library/albums/88/suggestions': { anchor: null, album: [], tracks: [], covers: [], notes: [], unavailable: [], fingerprinting: false },
    '/api/library/albums': { albums: [album], total: 1, limit: 100, offset: 0 },
  })
  const { w, router, store } = await mountLibrary()

  store.open = false; store.session = mkSession(); store.albums = [album]; store.phase = 'done'
  await flushPromises(); expect(router.currentRoute.value.name).toBe('library')

  store.phase = 'indexing'; store.open = true
  store.session = mkSession({ warnings: ["Album uploaded, but Shelf couldn't write its History entry."] })
  await flushPromises(); store.phase = 'done'; await flushPromises()
  expect(router.currentRoute.value.name).toBe('library')
  expect(w.text()).toContain("Album uploaded, but Shelf couldn't write its History entry.")
  expect(w.text()).toContain('Open album')

  store.phase = 'indexing'; store.session = mkSession(); await flushPromises()
  store.phase = 'done'; await flushPromises()
  expect(router.currentRoute.value.name).toBe('album')
  expect(router.currentRoute.value.params.id).toBe('88')
  expect(store.open).toBe(false)
  w.unmount()
})

test('drop read errors surface in Upload review on both .lib-main and .up-body', async () => {
  stubLib()
  const { w, store } = await mountLibrary(), badDrop = mkBadDrop()

  await w.find('.lib-main').trigger('drop', { dataTransfer: badDrop })
  await flushPromises()
  expect(store.open).toBe(true); expect(store.phase).toBe('review')
  expect(w.text()).toContain('Could not read dropped files: Permission denied')

  store.reset(); await flushPromises()
  await w.find('.up-body').trigger('drop', { dataTransfer: badDrop })
  await flushPromises()
  expect(store.phase).toBe('review')
  expect(w.text()).toContain('Could not read dropped files: Permission denied')

  store.phase = 'error'; store.error = 'network error'; store.canceling = true; await flushPromises()
  const errorBtns = w.findAll('.up-foot .key')
  expect(errorBtns.length).toBe(2)
  expect(errorBtns.every((b) => b.attributes('disabled') !== undefined)).toBe(true)
  w.unmount()
})

test.each([1280, 390])('add tracks in the album and refresh its existing row at %i px', async (width) => {
  const album = mkAlbum()
  const track = { id: 1, title: 'The original', artist: 'A', path: '07.flac', track: 7, disc: 2, duration: 60, quality: 'FLAC',
    format: 'flac', size: 64, revision: 'r1', error: '', issues: [], standard: [], extended: [], pictures: [] }
  const tracks = [track]
  const calls = stubLib({
    '/api/library/albums/88': () => ({ ...album, tracks: [...tracks], stale: false }),
    '/api/library/albums/88/suggestions': { anchor: null, album: [], tracks: [], covers: [], notes: [], unavailable: [], fingerprinting: false },
    '/api/library/albums': { albums: [album], total: 1, limit: 100, offset: 0 },
    '/api/library/uploads': mkSession({ state: 'uploading', received_bytes: 0, indexed: false,
      files: [{ index: 0, source_path: 'song.flac', dest_path: 'song.flac', size: 64, received: 0, audio: true }] }),
    '/api/library/uploads/s1/files/0': { received: 64, size: 64, complete: true, received_bytes: 64, total_bytes: 64 },
    '/api/library/uploads/s1/finish': () => {
      tracks.push({ ...track, id: 2, track: 8, path: 'song.flac', title: 'New song' })
      return mkSession({ albums: [mkAlbum({ tracks: 2 })] })
    },
  })
  const { w, router, store } = await mountLibrary(width)
  await router.push('/library/88')
  await flushPromises()
  await w.get('.add-tracks').trigger('click')
  await flushPromises()
  expect(store.target).toMatchObject({ id: 88, disc: 2, next: 8 })
  expect(w.get('.up-body').text()).toContain('Clean Album')
  expect(w.find('[webkitdirectory]').exists()).toBe(false)
  expect(w.get('input[type="file"][multiple]').attributes('accept')).not.toContain('zip')
  const pick = (name: string) => store.pickEntries([{ path: name, file: new File([new Uint8Array(64)], name) }])
  pick('sidecar.zip')
  await flushPromises()
  expect(store.canStart).toBe(false)
  await w.get('.up-foot .key').trigger('click')
  expect(store.target?.id).toBe(88)
  pick('song.flac')
  await flushPromises()
  expect(w.find('#up-folder').exists()).toBe(false)
  expect(w.get('.up-frow').text()).toContain('08 · song.flac')
  expect(w.get('.up-foot .key.sun').text()).toBe('Add 1 track')
  await w.get('.up-foot .key.sun').trigger('click')
  await flushPromises()
  expect(calls.some((c) => c.url.includes('uploads/check'))).toBe(false)
  const create = calls.find((c) => c.url === '/api/library/uploads')
  expect(JSON.parse(String(create?.init?.body))).toEqual({ album_id: 88, files: [{ path: 'song.flac', size: 64 }] })
  expect(store.target).toBeNull()
  expect(router.currentRoute.value.fullPath).toBe('/library/88')
  expect(w.text()).toContain('New song')
  w.unmount()
})

test.each([1280, 390])('skipped files keep the album results open until dismissed at %i px', async (width) => {
  const album = mkAlbum()
  stubLib({
    '/api/library/albums/88': { ...album, tracks: [], stale: false },
    '/api/library/albums/88/suggestions': { anchor: null, album: [], tracks: [], covers: [], notes: [], unavailable: [], fingerprinting: false },
  })
  const { w, store, router } = await mountLibrary(width)
  await router.push('/library/88')
  await flushPromises()
  store.beginTracks({ ...album, tracks: [], stale: false })
  store.open = true
  if (width < 720) await router.push('/library/88?upload=tracks')
  store.phase = 'finishing'
  await flushPromises()
  const skipped = [{ path: 'copy.mp3', reason: 'Already in this album' }]
  store.session = mkSession({ skipped, files: [{ index: 0, source_path: 'new.flac', dest_path: 'new.flac', size: 64, received: 64, audio: true }] })
  store.albums = [album]
  store.phase = 'done'
  await flushPromises()
  expect(w.get('.up-body [role=status]').text()).toContain('1 track added · 1 skipped')
  expect(w.get('[aria-label="Track results"]').findAll('[role=listitem]').map((item) => item.text())).toEqual(['new.flacAdded', 'copy.mp3Already in this album'])
  await w.get('.up-foot .key:not(.sun)').trigger('click')
  expect(store.phase).toBe('pick')
  expect(store.target?.id).toBe(album.id)
  store.session = mkSession({ skipped, audio_files: 0 })
  store.albums = [album]
  store.phase = 'done'
  await flushPromises()
  expect(w.text()).toContain('No new tracks · 1 skipped')
  expect(w.text()).toContain('The album is unchanged.')
  await w.get('.up-foot .key.sun').trigger('click')
  await flushPromises()
  expect(w.find('.up-body').exists()).toBe(false)
  expect(router.currentRoute.value.fullPath).toBe('/library/88')
  w.unmount()
})
