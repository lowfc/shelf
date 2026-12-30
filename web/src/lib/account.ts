import { tr } from './i18n'
import { ApiError } from '../api/client'

export type SignState = 'checking' | 'noanswer' | 'setup' | 'create' | 'creating' | 'differ' | 'short' | 'taken' | 'out' | 'ended' | 'busy' | 'waiting' | 'wrong' | 'many' | 'canceled' | 'failed' | 'hello'
export interface SignDisplay { lines: string[]; tone: '' | 'err' | 'warn' }
export const failed = (e: unknown): SignState =>
  e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError') ? 'canceled' : e instanceof ApiError && e.status === 401 ? 'wrong' : e instanceof ApiError && e.status === 429 ? 'many' : 'failed'
export const edits = (n: number) => (n === 0 ? tr('SIGN IN TO GO ON') : tr('{0} {1} KEPT', n, n === 1 ? tr('EDIT') : tr('EDITS')))
export function display(s: SignState, o: { name?: string; passkeys?: boolean; kept?: number } = {}): SignDisplay {
  const name = (o.name || '').toUpperCase()
  const map: Record<SignState, [string[], SignDisplay['tone']]> = {
    checking: [[tr('CHECKING ACCESS')], ''], noanswer: [[tr('NO ANSWER'), tr('TRY AGAIN')], 'err'],
    setup: [[tr('NO ACCOUNTS'), tr('ADD ONE ON THE SERVER')], ''], create: [[tr('NO ACCOUNTS YET'), tr('CREATE THE FIRST ONE')], ''],
    creating: [[tr('CREATING'), name], ''], differ: [[tr('PASSWORDS DIFFER'), tr('TYPE THEM AGAIN')], 'err'],
    short: [[tr('PASSWORD TOO SHORT'), tr('8 CHARACTERS OR MORE')], 'err'], taken: [[tr('USERNAME TAKEN'), tr('SIGN IN INSTEAD')], 'err'],
    out: [[tr('SIGNED OUT'), o.passkeys ? tr('PASSWORD OR PASSKEY') : tr('PASSWORD')], ''], ended: [[tr('SESSION ENDED'), edits(o.kept ?? 0)], 'warn'],
    busy: [[tr('CHECKING'), name], ''], waiting: [[tr('WAITING FOR'), tr('YOUR PASSKEY')], ''],
    wrong: [[tr('WRONG USERNAME'), tr('OR PASSWORD')], 'err'], many: [[tr('TOO MANY TRIES'), tr('TRY AGAIN LATER')], 'err'],
    canceled: [[tr('PASSKEY CANCELED'), tr('USE THE PASSWORD')], 'warn'], failed: [[tr('CAN\'T SIGN IN'), tr('TRY AGAIN')], 'err'],
    hello: [[tr('HELLO, {0}', name), tr('OPENING THE LIBRARY')], ''],
  }
  const [lines, tone] = map[s]; return { lines, tone }
}
export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
