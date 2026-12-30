import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, test, vi } from 'vitest'
import { coverFile } from '../lib/cover-input'
import CoverInput from './CoverInput.vue'

const image = () => new File(['pixels'], 'album.png', { type: 'image/png' })
const dispatch = (type: 'paste' | 'drop', files: File[]) => {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(ev, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: { files, types: ['Files'] } })
  document.body.dispatchEvent(ev)
  return ev.defaultPrevented
}
afterEach(() => vi.unstubAllGlobals())

test('native paste and window drops work without requesting clipboard read and listeners go away', async () => {
  const choose = vi.fn(), read = vi.fn()
  vi.stubGlobal('navigator', { clipboard: { read } })
  const w = mount(CoverInput, { props: { choose, exclusive: true }, attachTo: document.body })
  const f = image()
  expect(dispatch('paste', [f])).toBe(true)
  await flushPromises()
  expect(dispatch('drop', [f])).toBe(true)
  await flushPromises()
  expect(dispatch('paste', [])).toBe(false)
  expect(choose.mock.calls).toEqual([[f], [f]])
  expect(read).not.toHaveBeenCalled()
  w.unmount()
  expect(dispatch('paste', [f])).toBe(false)
  expect(dispatch('drop', [f])).toBe(false)
})

test('clipboard button requests only an image, supports permission denial and repeat selection', async () => {
  const choose = vi.fn(), read = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue([{ types: ['text/html', 'image/png'], getType: () => image() }])
  vi.stubGlobal('navigator', { clipboard: { read } })
  const w = mount(CoverInput, { props: { choose }, attachTo: document.body })
  const paste = w.findAll('button')[1]!
  await paste.trigger('click')
  await flushPromises()
  expect(w.get('[role=alert]').text()).toContain('choose a file')
  await paste.trigger('click')
  await flushPromises()
  expect(choose).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/png', name: 'cover.png' }))
  expect(w.find('[role=alert]').exists()).toBe(false)
  const input = w.get('input')
  Object.defineProperty(input.element, 'files', { value: [image()] })
  await input.trigger('change')
  await flushPromises()
  await input.trigger('change')
  expect(choose).toHaveBeenCalledTimes(3)
  w.unmount()
})

test('bad files and multiple covers show an error, mixed album drops stay with the importer', async () => {
  const choose = vi.fn(), f = image(), audio = new File(['a'], '01.flac')
  const w = mount(CoverInput, { props: { choose }, attachTo: document.body })
  expect(dispatch('drop', [audio, f])).toBe(false)
  expect(dispatch('drop', [f, f])).toBe(true)
  await flushPromises()
  expect(w.get('[role=alert]').text()).toMatch(/one image/)
  expect(choose).not.toHaveBeenCalled()
  expect(() => coverFile([audio])).toThrow('JPEG')
  expect(() => coverFile([new File([], 'empty.jpg')])).toThrow('JPEG')
  expect(coverFile([new File(['x'], 'image.JPG')]).type).toBe('image/jpeg')
  Object.defineProperty(f, 'size', { value: 32 * 1024 * 1024 + 1 })
  expect(() => coverFile([f])).toThrow('32 MiB')
  w.unmount()
})

test('a late clipboard read cannot replace the next selection after closing the dialog', async () => {
  let finish!: (items: unknown[]) => void
  const choose = vi.fn()
  vi.stubGlobal('navigator', { clipboard: { read: () => new Promise((resolve) => { finish = resolve }) } })
  const onBusy = vi.fn()
  const w = mount(CoverInput, { props: { choose, onBusy }, attachTo: document.body })
  await w.findAll('button')[1]!.trigger('click')
  expect(onBusy.mock.calls).toEqual([[true]])
  w.unmount()
  finish([{ types: ['image/png'], getType: () => image() }])
  await flushPromises()
  expect(onBusy.mock.calls).toEqual([[true], [false]])
  expect(choose).not.toHaveBeenCalled()
})

test('pasting text in an input stays native, even with an alternate image representation', async () => {
  const choose = vi.fn()
  const w = mount(CoverInput, { props: { choose }, attachTo: document.body })
  const text = document.createElement('textarea')
  document.body.append(text)
  const ev = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(ev, 'clipboardData', { value: { files: [image()], types: ['Files', 'text/plain'] } })
  text.dispatchEvent(ev)
  expect(ev.defaultPrevented).toBe(false)
  expect(choose).not.toHaveBeenCalled()
  text.remove()
  w.unmount()
})
