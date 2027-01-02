<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ApiError, errorText, get, post } from '../api/client'
import type { LibraryAlbum, LibraryAlbumDetail, LibraryPage, LibraryTrack, TrackMove } from '../api/types'
import { usePhone } from '../lib/async'
import { albumCoverUrl } from '../lib/covers'
import { count } from '../lib/format'
import { tr } from '../lib/i18n'
import { useEditor } from '../stores/editor'
import Cover from './Cover.vue'
import Icon from './Icon.vue'
import Modal from './Modal.vue'
import SearchField from './SearchField.vue'

const props = defineProps<{ album: LibraryAlbumDetail; track: LibraryTrack; blocked: string }>()
const emit = defineEmits<{ close: []; moved: [result: TrackMove] }>()
const editor = useEditor(), phone = usePhone()
const search = ref<InstanceType<typeof SearchField>>(), list = ref<HTMLElement>()
const query = ref(''), albums = shallowRef<LibraryAlbum[]>([]), selected = ref<number>()
const loading = ref(false), more = ref(false), loadError = ref(''), moveError = ref('')
const busy = ref(false), pending = ref<TrackMove>(), duplicate = ref<number>()
const target = computed(() => albums.value.find((a) => a.id === selected.value))
const available = computed(() => target.value && !editor.stagedFor(target.value.id) && !props.blocked && !busy.value && duplicate.value !== target.value.id)
const targetLabel = computed(() => {
  const a = target.value
  return a ? [a.title || a.folder, a.artist, a.year || ''].filter(Boolean).join(' · ') : ''
})
const title = computed(() => props.track.title || props.track.path.split('/').pop() || '')
let controller: AbortController | undefined, timer: ReturnType<typeof setTimeout> | undefined, offset = 0

// The destination search is independent of the library's filters and cursor.
async function load() {
  clearTimeout(timer)
  controller?.abort()
  const mine = (controller = new AbortController())
  loading.value = true; loadError.value = ''
  const params = new URLSearchParams({ sort: 'album', limit: '40', offset: String(offset) })
  if (query.value.trim()) params.set('q', query.value.trim())
  try {
    const page = await get<LibraryPage>(`/api/library/albums?${params}`, mine.signal)
    if (mine.signal.aborted) return
    const seen = new Set([props.album.id, ...albums.value.map((a) => a.id)])
    albums.value = [...albums.value, ...page.albums.filter((a) => !seen.has(a.id))]
    offset += page.albums.length
    more.value = page.albums.length > 0 && offset < page.total
  } catch (err) {
    if (!mine.signal.aborted) loadError.value = errorText(err)
  } finally { if (controller === mine) loading.value = false }
}
watch(query, () => {
  controller?.abort(); controller = undefined; clearTimeout(timer)
  offset = 0; albums.value = []; selected.value = undefined; more.value = false
  loadError.value = ''; moveError.value = ''; loading.value = true
  if (list.value) list.value.scrollTop = 0
  timer = setTimeout(load, 200)
}, { flush: 'sync' })
watch(selected, () => { moveError.value = '' })
onMounted(() => { void load(); if (!phone.value) void nextTick(() => search.value?.focus()) })
onBeforeUnmount(() => { clearTimeout(timer); controller?.abort() })

function close() {
  if (busy.value) return
  if (pending.value) emit('moved', pending.value)
  else emit('close')
}
async function move() {
  if (!target.value || !available.value) return
  const destination = target.value.id
  busy.value = true; moveError.value = ''
  try {
    const result = await post<TrackMove>(`/api/library/tracks/${props.track.id}/move`, {
      source_album_id: props.album.id, album_id: destination, revision: props.track.revision,
    })
    if (result.indexed) emit('moved', result)
    else pending.value = result
  } catch (err) {
    if (err instanceof ApiError && (err.body as { reason?: string } | undefined)?.reason === 'duplicate') duplicate.value = destination
    else moveError.value = errorText(err)
  } finally { busy.value = false }
}
</script>

<template>
  <Modal class="move-dialog" :title="tr('Move to album')" :closable="!busy" max-width="540px" describedby="move-song" @close="close">
    <div class="move-top">
      <div id="move-song" class="line g10">
        <Cover :url="albumCoverUrl(album.id, album.cover_v)" :size="44" />
        <div class="two grow">
          <span class="ttl"><span class="ell" :title="title">{{ title }}</span></span>
          <span class="sub ell">{{ [track.artist, album.title].filter(Boolean).join(' · ') }}</span>
        </div>
      </div>
      <SearchField v-if="!pending" ref="search" v-model="query" :label="tr('Destination album')" :placeholder="tr('Search by album or artist')" :disabled="busy" @submit="!offset && load()" />
    </div>
    <template v-if="!pending">
      <div ref="list" class="move-list" role="radiogroup" :aria-label="tr('Destination album')" :aria-busy="loading">
        <label v-for="a in albums" :key="a.id" class="option" :class="{ chosen: selected === a.id, held: editor.stagedFor(a.id) }">
          <input v-model="selected" type="radio" name="destination" :value="a.id" :disabled="busy || !!editor.stagedFor(a.id)" />
          <Cover :url="albumCoverUrl(a.id, a.cover_v)" :size="46" />
          <span class="two">
            <span class="ttl"><span class="ell" :title="a.title">{{ a.title || a.folder }}</span></span>
            <span class="sub ell">{{ [a.artist, a.year || '', count(a.tracks, 'track')].filter(Boolean).join(' · ') }}</span>
            <span class="folder ell" :title="a.folder">{{ editor.stagedFor(a.id) ? tr('This album has unsaved changes') : a.folder }}</span>
          </span>
          <span class="mark"><Icon v-if="selected === a.id" name="check" size="s" /></span>
        </label>
        <div v-if="loading" class="list-note" role="status">{{ tr('Loading albums…') }}</div>
        <div v-else-if="loadError" class="list-note"><span role="alert">{{ loadError }}</span><button type="button" class="key sm" @click="load">{{ tr('Try again') }}</button></div>
        <div v-else-if="more" class="list-note"><button type="button" class="key sm" :disabled="busy" @click="load">{{ tr('Show more albums') }}</button></div>
        <div v-else-if="!albums.length" class="list-note" role="status">{{ query.trim() ? tr('No other albums match your search.') : tr('There are no other albums in this library.') }}</div>
      </div>
      <div class="move-info">
        <p v-if="busy" role="status">{{ tr('Moving the track and updating the library…') }}</p>
        <p v-else-if="blocked || moveError" class="problem" role="alert">{{ blocked || moveError }}</p>
        <p v-else-if="duplicate && duplicate === selected" class="problem" role="alert">{{ tr('This recording is already in the selected album. The original was left in place.') }}</p>
        <template v-else>
          <p v-if="target" class="selected-album ell" :title="target.folder"><Icon name="move" size="s" /><span class="ell">{{ targetLabel }}</span></p>
          <p>{{ tr('Shelf will move the file, update its album tags and assign the next track number.') }}</p>
          <p v-if="target">{{ tr('If Navidrome cannot match the recording, favorites, ratings and playlists may not carry over.') }}</p>
          <p v-if="album.tracks.length === 1">{{ tr('This is the last track. The old album will disappear from the library.') }}</p>
        </template>
      </div>
    </template>
    <div v-else class="move-info" role="status">{{ tr('The track has moved. Shelf is still updating the library.') }}</div>
    <div class="ask-keys">
      <button v-if="pending" type="button" class="key sun" @click="close">{{ tr('Done') }}</button>
      <template v-else>
        <button type="button" class="key" :disabled="busy" @click="close">{{ tr('Cancel') }}</button>
        <button type="button" class="key sun" :disabled="!available" @click="move">
          <Icon name="move" size="s" />{{ busy ? tr('Moving…') : tr('Move') }}
        </button>
      </template>
    </div>
  </Modal>
</template>

<style scoped>
.rs .move-dialog { align-items: flex-start; padding-top: clamp(8px, 50dvh - 351px, 16dvh); }
.rs .move-top { flex: none; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; padding: 16px 18px; }
.rs .move-top :deep(.slash) { display: none; }
.rs .move-list { flex: 0 1 auto; min-height: 84px; max-height: min(42dvh, 336px); overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; border-block: 1px solid var(--line); }
.rs .option { position: relative; display: grid; grid-template-columns: 46px minmax(0, 1fr) 22px; align-items: center; gap: 12px; padding: 10px 18px; cursor: pointer; }
.rs .option + .option { border-top: 1px solid var(--line); }
.rs .option:hover { background: var(--win-2); }
.rs .option.chosen { background: var(--sel); }
.rs .option.held { cursor: default; opacity: .63; }
.rs .option input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.rs .option:has(:focus-visible) { outline: 2px solid var(--focus); outline-offset: -2px; }
.rs .mark { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--text-3); }
.rs .chosen .mark { background: var(--sun); color: var(--sun-ink); border-color: transparent; }
.rs .folder { font-size: 12px; color: var(--text-3); }
.rs .move-info, .rs .list-note { flex: none; padding: 14px 18px; color: var(--text-2); font-size: 13px; line-height: 1.45; }
.rs .move-info p { margin: 0; }
.rs .move-info p + p { margin-top: 5px; }
.rs .move-info .selected-album { display: flex; align-items: center; gap: 7px; color: var(--text); font-weight: 600; }
.rs .move-info .problem { color: var(--text); font-weight: 600; }
.rs .list-note { display: grid; justify-items: center; gap: 10px; text-align: center; }
@media (max-width: 420px) {
  .rs .move-top, .rs .option, .rs .move-info { padding-inline: 12px; }
  .rs .ask-keys { gap: 8px; padding: 0 12px 12px; }
  .rs .ask-keys .key { padding-inline: 12px; }
}
</style>
