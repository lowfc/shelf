import { locale, tr } from './i18n'

// Only translate recognized Shelf responses. Keep server diagnostics and
// user-supplied names intact when a response has a different shape.
export function serverMessage(text: string): string {
  if (locale.value === 'en' || !text) return text
  if (text.startsWith("the image can't be read: ")) return tr("the image can't be read")
  if (text.startsWith('a cover is JPEG or PNG, not ')) return tr('Use a JPEG or PNG image.')
  const ignoredAudio = /^Audio file (.+) is ignored by \.ndignore$/.exec(text)
  if (ignoredAudio) return tr('Audio file {0} is ignored by .ndignore', ignoredAudio[1])
  const source = /^(.+) doesn't answer, so its suggestions are missing\.$/.exec(text)
  if (source) return tr("{0} doesn't answer, so its suggestions are missing.", source[1])
  const shared = /^(\d+) other albums share this folder, and Navidrome shows the folder's cover for them too, so this changes their covers\.$/.exec(text)
  if (shared) return tr("{0} other albums share this folder, and Navidrome shows the folder's cover for them too, so this changes their covers.", shared[1])
  const split = /^Navidrome will show these tracks as (\d+) albums\. The album's star and rating go with the tracks that move, and an undo leaves them on neither album\.$/.exec(text)
  if (split) return tr("Navidrome will show these tracks as {0} albums. The album's star and rating go with the tracks that move, and an undo leaves them on neither album.", split[1])
  const remove = /^This deletes (\d+) files?, ([\d.]+) (bytes|KB|MB|GB), from the disk, and nothing brings them back\. Navidrome forgets the album, with its star, rating, plays and place in playlists\.$/.exec(text)
  if (remove) {
    const [, n, amount, unit] = remove
    const size = unit === 'bytes' ? amount + ' Б' : tr('{0} ' + unit, amount)
    return tr('This deletes {0} files, {1}, from the disk, and nothing brings them back. Navidrome forgets the album, with its star, rating, plays and place in playlists.', n, size)
  }
  const also = /^Another album is in this folder and goes too: (.+)\.$/.exec(text)
  if (also) return tr('Another album is in this folder and goes too: {0}.', also[1])
  const several = /^(\d+) other albums are in this folder and go too: (.+)\.$/.exec(text)
  if (several) return tr('{0} other albums are in this folder and go too: {1}.', several[1], several[2])
  return tr(text)
}
