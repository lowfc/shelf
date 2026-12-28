import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import type { Format, Item } from '../api/types'
import { createAppRouter } from '../router'
import { useDownloads } from '../stores/downloads'
import { useSources } from '../stores/sources'
import { download, item, Reply, source, stubApi } from '../testing/api'
import ItemAction from './ItemAction.vue'
import ReleaseActions from './ReleaseActions.vue'

const qobuz: Format[] = [
  { id: 'qobuz:27', label: 'Max', description: 'FLAC up to 24-bit 192 kHz', default: true, bit_depth: 24, sample_rate: 192000 },
  { id: 'qobuz:7', label: '24/96', description: 'FLAC up to 24-bit 96 kHz', bit_depth: 24, sample_rate: 96000 },
  { id: 'qobuz:6', label: 'CD', description: 'FLAC 16-bit 44.1 kHz', bit_depth: 16, sample_rate: 44100 },
  { id: 'qobuz:5', label: 'MP3 320', description: 'MP3 320 kbps' },
]

let pinia: ReturnType<typeof createPinia>
beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  useSources().list = [source('qobuz', 'Qobuz', { formats: qobuz })]
})
afterEach(() => vi.unstubAllGlobals())

function mountFor(it: Item) {
  return mount(ReleaseActions, { props: { item: it }, global: { plugins: [pinia, createAppRouter(createMemoryHistory())] } })
}

const labels = (w: ReturnType<typeof mountFor>) => w.findAll('.fmt-list [role="radio"]').map((b) => b.text())

test('a CD album offers CD in place of Max and queues it', async () => {
  const calls = stubApi({ '/api/downloads': new Reply(201, download(3)) })
  const w = mountFor(item('qobuz', 'cd', { quality: { codec: 'flac', bit_depth: 16, sample_rate: 44100 } }))
  expect(labels(w)).toEqual(['CDdefault', 'MP3 320'])
  await w.find('button.sun').trigger('click')
  await flushPromises()
  const post = calls.find((c) => c.init?.method === 'POST')!
  expect(JSON.parse(post.init!.body as string)).toMatchObject({ format: 'qobuz:6' })
})

test('a 24/96 album drops Max and keeps CD', () => {
  const w = mountFor(item('qobuz', 'hi', { quality: { codec: 'flac', bit_depth: 24, sample_rate: 96000 } }))
  expect(labels(w)).toEqual(['24/96default', 'CD', 'MP3 320'])
})

test('Download and Retry fill the same search column with the format button', async () => {
  const album = item('qobuz', 'album')
  const w = mount(ItemAction, { props: { itemRef: album.ref, title: album.title, layout: 'wide' }, global: { plugins: [pinia] } })
  expect(w.get('.split.block').text()).toBe('Download')
  await w.setProps({ status: { state: 'failed' } })
  expect(w.get('.split.block').text()).toBe('Retry')
  expect(w.get('.split.block button:last-child').attributes('aria-label')).toBe('Choose format')
})

test('a 24/192 album, a playlist and an album of unknown quality offer every format', () => {
  const all = ['Maxdefault', '24/96', 'CD', 'MP3 320']
  expect(labels(mountFor(item('qobuz', 'max', { quality: { codec: 'flac', bit_depth: 24, sample_rate: 192000 } })))).toEqual(all)
  const playlist = item('qobuz', 'p', { ref: { source: 'qobuz', kind: 'playlist', id: 'p' }, quality: { bit_depth: 16, sample_rate: 44100 } })
  expect(labels(mountFor(playlist))).toEqual(all)
  expect(labels(mountFor(item('qobuz', 'unknown')))).toEqual(all)
})

test('a pick the next album does not offer falls back to its default', async () => {
  const w = mountFor(item('qobuz', 'hi', { quality: { bit_depth: 24, sample_rate: 192000 } }))
  await w.findAll('.fmt-list [role="radio"]').find((b) => b.text() === '24/96')!.trigger('click')
  await w.setProps({ item: item('qobuz', 'cd', { quality: { bit_depth: 16, sample_rate: 44100 } }) })
  expect(w.find('button.sun').text()).toContain('CD')
})

test('a row of a CD album downloads in CD and its menu leaves out Max', async () => {
  const calls = stubApi({ '/api/downloads': new Reply(201, download(4)) })
  const cd = item('qobuz', 'cd')
  const w = mount(ItemAction, {
    props: { itemRef: cd.ref, title: 'CD album', quality: { bit_depth: 16, sample_rate: 44100 }, layout: 'wide' },
    global: { plugins: [pinia, createAppRouter(createMemoryHistory())] },
    attachTo: document.body,
  })
  await w.find('[aria-label="Choose format"]').trigger('click')
  expect(w.findAll('[role="menuitemradio"] .bold').map((b) => b.text())).toEqual(['CD', 'MP3 320'])
  await w.find('[aria-label="Download CD album"]').trigger('click')
  await flushPromises()
  const post = calls.find((c) => c.init?.method === 'POST')!
  expect(JSON.parse(post.init!.body as string)).toMatchObject({ format: 'qobuz:6' })
  w.unmount()
})

test.each(['wide', 'phone', 'narrow', 'track', 'panel', 'phone panel'] as const)('in-library %s confirms the selected format before queueing', async (layout) => {
  const host = document.createElement('div')
  host.className = 'rs'
  document.body.append(host)
  const album = item('qobuz', 'cd', { status: { state: 'in_library' }, quality: { bit_depth: 16, sample_rate: 44100 } })
  const calls = stubApi({ '/api/downloads': new Reply(201, download(5, { item_id: 'cd', status: 'queued' })) })
  if (layout === 'phone panel') vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  const w = layout === 'panel' || layout === 'phone panel' ? mountFor(album) : mount(ItemAction, {
    props: { layout, itemRef: album.ref, title: album.title, status: album.status, quality: album.quality },
    global: { plugins: [pinia, createAppRouter(createMemoryHistory())] },
  })
  try {
    const open = () => w.get(layout.endsWith('panel') ? 'button.sun' : '[aria-label*="again"]').trigger('click')
    if (layout === 'panel') await w.findAll('[role="radio"]')[1]!.trigger('click')
    if (layout === 'phone panel') await w.get('[aria-label="Choose format"]').trigger('click')
    await open()
    expect(w.find('[role="menu"]').exists()).toBe(false)
    expect(host.textContent).toContain('may skip complete files')
    expect(host.querySelectorAll('[role="radio"]')).toHaveLength(2)
    host.querySelector<HTMLButtonElement>('.key:not(.sun)')!.click()
    await flushPromises()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(calls).toHaveLength(0)
    await open()
    const store = useDownloads()
    store.items[4] = download(4, { item_id: 'cd', status: 'running' })
    await flushPromises()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    store.items[4]!.status = layout.endsWith('panel') ? 'failed' : 'partial'
    await flushPromises()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    await open()
    if (layout !== 'panel') host.querySelectorAll<HTMLButtonElement>('[role="radio"]')[1]!.click()
    await flushPromises()
    expect(host.querySelector('[aria-checked="true"]')?.textContent).toContain('MP3')
    host.querySelector<HTMLButtonElement>('.key.sun')!.click()
    await flushPromises()
    expect(calls).toHaveLength(1)
    expect(JSON.parse(calls[0]!.init!.body as string)).toEqual({ ref: album.ref, format: 'qobuz:5', force: true })
    expect(store.deskNotice).toMatchObject({ title: 'Queued', lamp: '' })
    expect(w.get('a').attributes('href')).toBe('/downloads/5')
  } finally { w.unmount(); host.remove() }
})
