import { readonly, ref } from 'vue'

export type Locale = 'en' | 'ru'
const current = ref<Locale>('en')
export const locale = readonly(current)
export const localeError = ref('')
const key = 'shelf.locale'
let requested: Locale = 'en'
let ru: Readonly<Record<string, string>> = {}

export function initLocale() {
  let language: Locale = 'en'
  try { if (localStorage.getItem(key) === 'ru') language = 'ru' } catch {}
  return setLocale(language, false)
}

export async function setLocale(language: Locale, remember = true) {
  requested = language
  localeError.value = ''
  if (language === 'ru') {
    try { ru = (await import('./ru')).ru }
    catch {
      if (requested === language) localeError.value = 'Could not load Russian. Reload the page and try again.'
      return
    }
  }
  if (requested !== language) return
  current.value = language
  document.documentElement.lang = language
  if (remember) {
    try { localStorage.setItem(key, language) } catch {}
  }
}

// English copy is the fallback. Values are substituted once, never translated.
export function tr(message: string, ...values: unknown[]): string {
  const pattern = locale.value === 'ru' && Object.hasOwn(ru, message) ? ru[message]! : message
  return values.length ? pattern.replace(/\{(\d+)\}/g, (_, i: string) => String(values[Number(i)])) : pattern
}

const pluralRules = new Intl.PluralRules('ru')
const forms: Record<string, [string, string, string]> = {
  album: ['альбом', 'альбома', 'альбомов'], track: ['трек', 'трека', 'треков'], artist: ['исполнитель', 'исполнителя', 'исполнителей'],
  playlist: ['плейлист', 'плейлиста', 'плейлистов'], release: ['релиз', 'релиза', 'релизов'], download: ['скачивание', 'скачивания', 'скачиваний'],
  tag: ['тег', 'тега', 'тегов'], field: ['поле', 'поля', 'полей'], file: ['файл', 'файла', 'файлов'], list: ['список', 'списка', 'списков'],
  issue: ['проблема', 'проблемы', 'проблем'], problem: ['проблема', 'проблемы', 'проблем'], change: ['правка', 'правки', 'правок'], edit: ['правка', 'правки', 'правок'],
  fix: ['исправление', 'исправления', 'исправлений'], suggestion: ['подсказка', 'подсказки', 'подсказок'], rule: ['правило', 'правила', 'правил'],
  proposal: ['предложение', 'предложения', 'предложений'], user: ['пользователь', 'пользователя', 'пользователей'],
  'Memory rule': ['правило памяти', 'правила памяти', 'правил памяти'], 'guide suggestion': ['рекомендация', 'рекомендации', 'рекомендаций'],
  'evidence item': ['обоснование', 'обоснования', 'обоснований'], 'tag write': ['запись тега', 'записи тегов', 'записей тегов'],
  'folder artwork change': ['замена обложки папки', 'замены обложки папки', 'замен обложки папки'],
  'other list': ['другой список', 'других списка', 'других списков'], 'skipped file': ['пропущенный файл', 'пропущенных файла', 'пропущенных файлов'],
  'more list': ['список', 'списка', 'списков'], 'more track': ['трек', 'трека', 'треков'],
  minute: ['минуту', 'минуты', 'минут'], hour: ['час', 'часа', 'часов'], day: ['день', 'дня', 'дней'],
}

export function noun(n: number, word: string): string {
  const values = forms[word]
  if (locale.value === 'ru' && values) {
    const category = pluralRules.select(n)
    return values[category === 'one' ? 0 : category === 'few' ? 1 : 2]
  }
  return n === 1 ? word : word + (word === 'fix' ? 'es' : 's')
}

// In history and source labels the same English word names an action.
export function actionName(action: string): string {
  return locale.value === 'ru' ? (ru['action.' + action] ?? tr(action)) : action
}
