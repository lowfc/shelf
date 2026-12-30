import { afterEach, expect, test, vi } from 'vitest'
import { count, numberText, releaseDate } from './format'
import { actionName, initLocale, locale, setLocale, tr } from './i18n'
import { keyGroupsByPage, pagesGroup } from './keys'
import { serverMessage } from './messages'
import { ru } from './ru'
import { fieldLabel, issueName, mainFields } from './tags'

afterEach(async () => {
  vi.unstubAllGlobals()
  await setLocale('en', false)
  localStorage.clear()
  document.documentElement.lang = 'en'
})

test('English is the default even on an unknown preference, Russian survives reload', async () => {
  localStorage.setItem('shelf.locale', 'pl')
  await initLocale()
  expect(locale.value).toBe('en')
  expect(tr('Save')).toBe('Save')
  await setLocale('ru')
  expect(document.documentElement.lang).toBe('ru')
  expect(localStorage.getItem('shelf.locale')).toBe('ru')
  await setLocale('en', false)
  await initLocale()
  expect(locale.value).toBe('ru')
  expect(tr('Save')).toBe('Сохранить')
  expect(actionName('Save')).toBe('Сохранение')
  expect(tr('Unknown message')).toBe('Unknown message')
  expect(tr('Open {0}', 'Save {0} $&')).toContain('Save {0} $&')
  expect(tr('constructor')).toBe('constructor')
  expect(fieldLabel('albumartist')).toBe('Исполнитель альбома')
  expect(issueName('no_cover')).toBe('Без обложки')
  expect(releaseDate('2026-03-08')).toBe('8 марта 2026')
  expect([1, 2, 5, 11, 21, 22, 111].map((n) => count(n, 'track'))).toEqual([
    '1 трек', '2 трека', '5 треков', '11 треков', '21 трек', '22 трека', '111 треков',
  ])
})

test('Russian messages preserve the English placeholders', () => {
  const tokens = (s: string) => s.match(/\{\d+\}/g)?.sort() ?? []
  for (const [source, translated] of Object.entries(ru)) {
    expect(translated.trim(), source).not.toBe('')
    expect(tokens(translated), source).toEqual(tokens(source))
  }
})

test('localized warnings preserve file counts, sizes and album names', async () => {
  await setLocale('ru')
  expect(serverMessage('Already in this album')).toBe('Уже есть в этом альбоме')
  expect(serverMessage('Another album is in this folder and goes too: Save by Artist.')).toContain('Save by Artist')
  expect(serverMessage("3 other albums share this folder, and Navidrome shows the folder's cover for them too, so this changes their covers.")).toContain('3')
  expect(serverMessage('This deletes 2 files, 71 MB, from the disk, and nothing brings them back. Navidrome forgets the album, with its star, rating, plays and place in playlists.')).toContain('2, 71 МБ')
  expect(serverMessage('details: α.flac')).toBe('details: α.flac')
})

test('labels supplied by the editor and keyboard guide are in the Russian catalog', () => {
  const groups = [...Object.values(keyGroupsByPage).flat(), pagesGroup()]
  const labels = [...mainFields.map((f) => f.label), ...groups.flatMap((g) => [g.name, ...g.keys.map((k) => k.what)])]
  expect(labels.filter((label) => !Object.hasOwn(ru, label))).toEqual([])
})

test('the last switch wins while Russian is still loading', async () => {
  const pending = setLocale('ru')
  await setLocale('en')
  await pending
  expect(locale.value).toBe('en')
  expect(document.documentElement.lang).toBe('en')
  expect(localStorage.getItem('shelf.locale')).toBe('en')
})

test('the language switch and localized numbers work without browser storage', async () => {
  vi.stubGlobal('localStorage', {
    getItem() { throw new Error('denied') },
    setItem() { throw new Error('denied') },
  })
  await initLocale()
  expect(numberText(56789)).toBe('56,789')
  await setLocale('ru')
  expect(numberText(56789)).toMatch(/^56\s789$/)
  expect(tr('Language')).toBe('Язык')
})
