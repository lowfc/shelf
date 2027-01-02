<script setup lang="ts">
import { serverMessage } from '../lib/messages'
import { tr } from '../lib/i18n'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import type { LibraryAlbum, LibraryTrack, TrackMove } from '../api/types'
import Icon from '../components/Icon.vue'
import LibBulk from '../components/LibBulk.vue'
import LibCoverDialog from '../components/LibCoverDialog.vue'
import LibMoveDialog from '../components/LibMoveDialog.vue'
import LibEditor from '../components/LibEditor.vue'
import LibGuide from '../components/LibGuide.vue'
import LibHistory from '../components/LibHistory.vue'
import LibList from '../components/LibList.vue'
import LibPhoneField from '../components/LibPhoneField.vue'
import LibSaveBar from '../components/LibSaveBar.vue'
import LibSplit from '../components/LibSplit.vue'
import LibTracks from '../components/LibTracks.vue'
import LibUploadContent from '../components/LibUploadContent.vue'
import Modal from '../components/Modal.vue'
import { keepNum, readNum, useFocusTrap, usePhone, vVars } from '../lib/async'
import { useCoverTransfer } from '../lib/cover-input'
import { keyWord, reversible, slotWords, undoSlot } from '../lib/history'
import { blurActiveInput, useKeys } from '../lib/keys'
import { fieldView, isGuide, mainFields, offersFor } from '../lib/tags'
import { useFileDrop } from '../lib/upload'
import { useBulk } from '../stores/bulk'
import { useEditor } from '../stores/editor'
import { useHelp } from '../stores/help'
import { useHistory } from '../stores/history'
import { useInbox } from '../stores/inbox'
import { libraryQuery, useLibrary } from '../stores/library'
import { usePlayer } from '../stores/player'
import { useUpload } from '../stores/upload'

const route = useRoute(), router = useRouter(), inbox = useInbox(), library = useLibrary(), phone = usePhone(), editor = useEditor(), player = usePlayer(), help = useHelp(), bulk = useBulk(), history = useHistory(), upload = useUpload()
const albumQuery = (extra: Record<string, string> = {}) => libraryQuery(route.query, library.appliedQuery, extra)
const listLoc = () => ({ name: 'library', query: albumQuery() })
const list = ref<InstanceType<typeof LibList>>(), editorPanel = ref<InstanceType<typeof LibEditor>>(), tracksPanel = ref<InstanceType<typeof LibTracks>>(), phoneAskEl = ref<HTMLElement>()
useFocusTrap(phoneAskEl, () => editor.cancelAsks(), { initialSelector: '.ask-keys .key:not(.sun)' })

const id = computed(() => (route.params.id ? Number(route.params.id) : undefined))
const field = computed(() => (typeof route.query.field === 'string' ? route.query.field : ''))
const issues = computed(() => route.query.view === 'issues'), guide = computed(() => route.query.view === 'guide')
const phoneUpload = computed(() => phone.value && ((!id.value && route.query.upload === '1') ||
  (!!id.value && route.query.upload === 'tracks' && upload.target?.id === id.value)))
const uploadTitle = computed(() => upload.target ? tr('Add tracks') : tr('Upload album'))
const disabledReason = computed(() => {
  if (upload.active) return upload.target?.id === id.value ? '' : tr('Finish the current upload first')
  if (editor.staged || editor.saving) return tr('Save or discard your changes before adding tracks')
  if (!editor.album || editor.album.stale || editor.deleting || !editor.readable.length) return tr('Wait for the album to be ready')
  return ''
})
const moveTrack = ref<LibraryTrack>()
let moved: TrackMove | undefined
const moveReason = computed(() => {
  if (upload.active) return tr('Finish the current upload first')
  if (editor.staged || editor.saving) return tr('Save or discard your changes before moving a track')
  if (!editor.album || editor.album.stale || editor.deleting || bulk.working) return tr('Wait for the album to be ready')
  return ''
})
function openMovedTrack(result: TrackMove) {
  moveTrack.value = undefined
  moved = result
  void Promise.allSettled([library.load(), library.loadFilters()])
  void router.replace({ name: 'album', params: { id: result.album_id }, query: albumQuery() })
}
const albumHistory = computed(() => !!id.value && route.query.view === 'history'), historyOpenId = ref<number | null>(null)
const { dragging: deskDrop, on: deskDropOn } = useFileDrop(() => upload.active, (dt) => upload.pickDrop(dt, true))
const isViewingUpload = computed(() => (phone.value ? phoneUpload.value : upload.open))

function openUpload() {
  if (!upload.active && upload.target) upload.reset()
  if (phone.value) void router.push({ name: 'library', query: albumQuery({ upload: '1' }) })
  else upload.open = true
}
function addTracks() {
  if (!editor.album || disabledReason.value) return
  if (!upload.active) upload.beginTracks(editor.album)
  if (phone.value) void router.push({ query: albumQuery({ upload: 'tracks' }) })
  else upload.open = true
}
function closeUpload() {
  if (phone.value) void router.replace(id.value ? { query: albumQuery() } : listLoc())
  else upload.open = false
}
function toggleUpload() {
  if (isViewingUpload.value) closeUpload()
  else openUpload()
}
function openUploadedAlbum(album: LibraryAlbum) {
  upload.open = false; historyOpen.value = false; bulk.panel = false; upload.reset()
  if (id.value === album.id) void router.replace({ query: albumQuery() })
  else void router.push({ name: 'album', params: { id: album.id }, query: albumQuery() })
}
watch(() => upload.phase, (next) => {
  if (next !== 'done' || upload.indexFailed || upload.albums.length !== 1) return
  const album = upload.albums[0]!
  if (upload.target?.id === album.id && id.value === album.id && upload.session?.audio_files && !editor.staged && !editor.saving && !editor.deleting) {
    editor.close()
    void editor.open(album.id)
  }
  const skipped = upload.target && upload.session?.skipped?.length
  if (isViewingUpload.value && !skipped && !upload.session?.warnings?.length) openUploadedAlbum(album)
})
watch(albumHistory, (on) => { if (!on) historyOpenId.value = null })
const undoChange = computed(() => { const c = albumHistory.value ? history.changes.find((x) => x.id === historyOpenId.value) : undefined; return c && undoSlot(c) ? c : undefined })
const coverOpen = ref(false), historyOpen = ref(route.query.history === '1')
const initialCover = ref<File[]>()
watch(coverOpen, (open) => { if (!open) initialCover.value = undefined })
watch([id, () => editor.trackId], () => { coverOpen.value = false }, { flush: 'sync' })
const droppingCover = useCoverTransfer(
  () => !!editor.album && !coverOpen.value && !isViewingUpload.value && !historyOpen.value && !albumHistory.value &&
    !guide.value && !issues.value && !field.value && !editor.saving && !editor.deleting && !bulk.panel &&
    !document.querySelector('[aria-modal=true], dialog[open]'),
  (files) => { initialCover.value = files; coverOpen.value = true },
)
const historyChangeId = computed(() => { const n = Number(Array.isArray(route.query.change) ? route.query.change[0] : route.query.change); return Number.isInteger(n) && n > 0 ? n : null })
watch(() => route.query.history, (h) => { historyOpen.value = h === '1' })

watch(id, async (next) => {
  player.stop(); moveTrack.value = undefined
  const result = moved; moved = undefined
  if (!next) { editor.close(); return }
  bulk.panel = false
  await editor.open(next)
  if (result?.album_id !== next || editor.album?.id !== next || !editor.tracks.some((t) => t.id === result.track_id)) return
  editor.trackId = result.track_id
  await nextTick()
  const row = document.querySelector<HTMLElement>('.lib-tracks .row.cur')
  row?.querySelector<HTMLElement>('.lib-open')?.focus({ preventScroll: true })
  row?.scrollIntoView?.({ block: 'center' })
}, { immediate: true })
watch(() => bulk.working, (w) => { if (w && bulk.run?.kind === 'save' && !id.value) bulk.panel = true }, { immediate: true })
watch(() => editor.album?.id, (now) => { if (now && id.value && now !== id.value) void router.replace({ name: 'album', params: { id: now }, query: route.query }) })
watch(() => editor.gone, (gone) => { if (gone !== null) { editor.gone = null; if (gone === id.value) void router.push(listLoc()) } })

const askTitles: Record<string, string> = { split: 'Split this album?', merge: 'Merge these albums?', album_artist: 'Rename the album artist?', shared_cover: 'Change the shared cover?' }
const askTitle = computed(() => { const w = editor.asks ?? []; return w.some((x) => x.kind === 'shared_folder') ? tr('Delete these albums?') : w.some((x) => x.kind === 'delete') ? tr('Delete this album?') : w.length === 1 ? tr(askTitles[w[0]!.kind] ?? 'Save anyway?') : tr('Save anyway?') })

const stepTrack = (by: number) => { const ts = editor.readable, at = ts.findIndex((t) => t.id === editor.trackId); editor.trackId = ts[Math.max(0, Math.min(ts.length - 1, at === -1 ? (by > 0 ? 0 : ts.length - 1) : at + by))]?.id ?? null }
function accept(n: number) {
  const f = mainFields.find((m) => m.field === editor.cursor); if (!f) return
  const s = offersFor(editor.suggestions, f.field, editor.trackId, !!f.perTrack && !editor.selected, fieldView(editor.scope, f.field, editor.stage), !!f.multi).shown[n]
  if (s) editor.take(s, !!f.multi)
}
function leave(): boolean {
  if (editor.noteOn) { editor.noteOn = null; return true }
  if (coverOpen.value) { coverOpen.value = false; return true }
  if (blurActiveInput()) return true
  if (bulk.panel) { bulk.panel = false; return true }
  if (bulk.selecting) { bulk.toggleSelecting(); return true }
  if (historyOpen.value) { historyOpen.value = false; return true }
  if (albumHistory.value) { void router.push({ query: albumQuery() }); return true }
  if (id.value) { void router.push(listLoc()); return true }
  return !!list.value?.clearRow()
}
const canSwitchAlbum = () => !!id.value && !bulk.selecting && !bulk.panel && !historyOpen.value
useKeys([
  { key: 'Escape', inInput: true, run: leave },
  { key: 's', mod: true, inInput: true, run: () => { if (editor.staged > 0 && !editor.saving) void editor.save() } },
  { key: 'd', mod: true, shift: true, inInput: true, run: () => editor.discard() },
  { key: '/', run: () => list.value?.focusSearch() },
  { key: 'f', run: () => list.value?.toggleFilter() },
  { key: 'u', run: toggleUpload },
  { key: 'h', run: () => { historyOpen.value = !historyOpen.value } },
  { key: 'b', run: () => { bulk.panel = !bulk.panel && (bulk.count > 0 || !!bulk.run) } },
  { key: 'x', run: () => !!list.value?.pickRow() },
  { key: 'a', run: () => editorPanel.value?.toggleAll() },
  { key: 'c', run: () => { coverOpen.value = !!id.value } },
  { key: 'r', run: () => { if (editor.cursor) editor.drop(editor.cursor) } },
  { key: '+', run: () => { const c = editor.cursor; if (c && mainFields.find((m) => m.field === c)?.multi) editor.edit(c, [...fieldView(editor.scope, c, editor.stage).values, '']) } },
  { key: 'n', run: () => { editor.noteOn = editor.noteOn ? null : editor.cursor } },
  { key: '1', run: () => accept(0) },
  { key: '2', run: () => accept(1) },
  { key: '3', run: () => accept(2) },
  { key: '[', run: () => stepTrack(-1) },
  { key: ']', run: () => stepTrack(1) },
  { key: '0', run: () => { editor.trackId = null } },
  { key: ' ', run: () => { const t = editor.selected ?? player.track ?? editor.readable[0]; if (!t) return false; player.toggle(t); return true } },
  { key: 'ArrowLeft', run: () => !!tracksPanel.value?.skip(-10) },
  { key: 'ArrowRight', run: () => !!tracksPanel.value?.skip(10) },
  { key: 'i', run: () => { const checks = editor.album?.issues; const i = checks?.find((x) => !isGuide(x.kind) && editor.fixable(x)) ?? checks?.find((x) => isGuide(x.kind) && editor.fixable(x)); if (!i) return false; editor.applyFix(i); return true } },
  { key: 'Enter', run: () => {
    const rowId = list.value?.rowAlbumId()
    if (!id.value || (rowId && rowId !== id.value)) return !!list.value?.openRow()
    const input = document.querySelector<HTMLElement>(`[data-target="${editor.cursor}"] input`)
    if (!input) return false
    input.focus()
    return true
  } },
  { key: 'ArrowUp', run: () => !!list.value?.step(-1, canSwitchAlbum()) },
  { key: 'ArrowDown', run: () => !!list.value?.step(1, canSwitchAlbum()) },
  { key: 'k', run: () => !!list.value?.step(-1, canSwitchAlbum()) },
  { key: 'j', run: () => !!list.value?.step(1, canSwitchAlbum()) },
], { enabled: () => !editor.asks && !editor.deleting })
onBeforeUnmount(() => { help.note = null; editor.close() })

const listW = ref(readNum('library.list', 372)), tracksW = ref(readNum('library.tracks', 322))
const moveList = (d: number) => { listW.value = Math.min(720, Math.max(280, listW.value + d)); keepNum('library.list', listW.value) }
const moveTracks = (d: number) => { tracksW.value = Math.min(560, Math.max(240, tracksW.value - d)); keepNum('library.tracks', tracksW.value) }
const widths = computed(() => ({ '--list-w': `${listW.value}px`, '--tracks-w': `${tracksW.value}px` }))
const saveSlot = computed(() => editor.staged > 0 || !!editor.saving || !!editor.deleting || !!editor.outcome)
</script>

<template>
  <div v-if="phone" class="stack">
    <section v-if="phoneUpload" class="win" aria-labelledby="lu-t">
      <div class="tb">
        <button type="button" class="wbtn" :aria-label="id ? tr('Back to the album') : tr('Back to library')" @click="closeUpload()"><Icon name="back" /></button>
        <h1 id="lu-t">{{ uploadTitle }}</h1>
        <span class="stripes"></span>
        <span v-if="upload.active" class="led run blink" :title="tr('Upload in progress')"></span>
      </div>
      <div class="vscroll"><LibUploadContent part="body" @open-album="openUploadedAlbum" /></div>
    </section>
    <LibList v-else-if="!id" :class="{ 'has-inbox': inbox.enabled }" @upload="openUpload()">
      <template #caps>
        <button type="button" class="wbtn txt sun up-cap" :aria-label="upload.active ? tr('Upload album, upload in progress') : tr('Upload album')" @click="openUpload()">
          <Icon name="upload" size="s" /><span class="up-lbl">{{ tr('Upload') }}</span>
          <span v-if="upload.active" class="led run blink" :title="tr('Upload in progress')"></span>
        </button>
        <RouterLink v-if="inbox.enabled" class="wbtn txt inbox-cap" to="/inbox">{{ tr('Inbox') }}<template v-if="inbox.waiting"><span class="led" :title="inbox.waiting"></span><span class="sr">, {{ inbox.waiting }}</span></template></RouterLink>
      </template>
    </LibList>
    <section v-else-if="guide" class="win" aria-labelledby="lg-t"><div class="tb"><button type="button" class="wbtn" :aria-label="tr('Back to the album')" @click="router.push({ query: albumQuery() })"><Icon name="back" /></button><h1 id="lg-t">{{ tr('Tagging guide') }}</h1><span class="stripes"></span></div><div class="vscroll"><LibGuide /></div></section>
    <LibHistory v-else-if="id && albumHistory" v-model:open="historyOpenId" :album-id="id" :change-id="historyChangeId" />
    <LibPhoneField v-else-if="field" :field="field" />
    <LibEditor v-else :move-reason="moveReason" @move="moveTrack = $event" :view="issues ? 'issues' : 'album'" @cover="coverOpen = true">
      <template #trackActions>
        <button type="button" class="key sun sm add-tracks" :disabled="!!disabledReason" :title="disabledReason || undefined" @click="addTracks">
          <Icon name="upload" size="s" />{{ tr('Add tracks') }}
        </button>
      </template>
    </LibEditor>
    <div v-if="phoneUpload && upload.phase !== 'pick'" class="win slot tall"><LibUploadContent part="footer" @open-album="openUploadedAlbum" /></div>
    <div v-if="id && player.track && !phoneUpload" class="win slot" role="group" :aria-label="tr('Player')"><LibTracks part="player" /></div>
    <div v-if="help.note" class="win slot tall" role="note"><div class="lib-note"><span class="line g8"><span class="grow bold">{{ help.note.title }}</span><button type="button" class="wbtn" :aria-label="tr('Close the note')" @click="help.note = null"><Icon name="close" /></button></span><p class="t2">{{ help.note.text }}</p><button v-if="!albumHistory" type="button" class="link start" @click="router.push({ query: albumQuery({ view: 'guide' }) }); help.note = null">{{ tr('Tagging guide') }}</button></div></div>
    <section v-if="editor.asks" ref="phoneAskEl" class="win slot tall" role="alertdialog" aria-modal="true" aria-labelledby="ask-t" aria-describedby="ask-d">
      <div class="tb"><span class="led warn"></span><h2 id="ask-t" class="ell">{{ askTitle }}</h2><span class="stripes"></span></div>
      <div id="ask-d" class="col g10 ask-body"><p v-for="w in editor.asks" :key="w.kind">{{ serverMessage(w.message) }}</p></div>
      <div class="ask-keys"><button type="button" class="key" @click="editor.cancelAsks()">{{ tr('Cancel') }}</button><button type="button" class="key sun" @click="editor.confirmAsks()">{{ tr(editor.askKey) }}</button></div>
    </section>
    <div v-else-if="undoChange" class="win slot tall">
      <div v-if="reversible(undoChange)" class="lib-save" role="group" :aria-label="`${undoChange.undone ? tr('Redo') : tr('Undo')} ${undoChange.run ? tr('the run') : tr('this Save')}`"><div class="lcd"><span class="lcd-l">{{ slotWords(undoChange, history.details[undoChange.id]?.files) }}</span></div><button type="button" class="key" :disabled="history.busy(undoChange)" @click="history.reverse(undoChange)">{{ keyWord(undoChange) }}</button></div>
      <div v-else class="lib-save" role="status"><div class="lcd row-lcd"><span class="led run blink"></span><span class="lcd-l">{{ slotWords(undoChange, history.details[undoChange.id]?.files) }}</span></div></div>
    </div>
    <div v-else-if="id && saveSlot && !albumHistory && !phoneUpload" class="win slot tall"><LibSaveBar /></div>
  </div>
  <main v-else v-vars="widths" class="lib-main" :class="{ 'lib-drop': deskDrop }" v-on="deskDropOn">
    <LibList ref="list" class="list" :wide="!id && !historyOpen && !bulk.panel" :current="id" @upload="openUpload()">
      <template #caps>
        <button type="button" class="wbtn txt sun up-cap" :aria-pressed="upload.open" @click="toggleUpload()">
          <Icon name="upload" />{{ tr('Upload') }}<template v-if="upload.active"><span class="led run blink" :title="tr('Upload in progress')"></span><span class="sr">{{ tr(', upload in progress') }}</span></template>
        </button>
        <button type="button" class="wbtn txt" :aria-pressed="bulk.selecting" @click="bulk.toggleSelecting()">{{ tr('Select') }}</button>
        <button type="button" class="wbtn txt" :aria-pressed="historyOpen" @click="historyOpen = !historyOpen">{{ tr('History') }}</button>
      </template>
    </LibList>
    <template v-if="bulk.panel"><LibSplit :label="tr('album list')" @move="moveList" /><LibBulk class="editor" /></template>
    <template v-else-if="historyOpen"><LibSplit :label="tr('album list')" @move="moveList" /><LibHistory class="editor" :change-id="historyChangeId" @close="historyOpen = false" /></template>
    <template v-else-if="id && albumHistory"><LibSplit :label="tr('album list')" @move="moveList" /><LibHistory class="editor" :album-id="id" :change-id="historyChangeId" @close="router.push(listLoc())" @editor="router.push({ query: albumQuery() })" /></template>
    <template v-else-if="id"><LibSplit :label="tr('album list')" @move="moveList" /><LibEditor ref="editorPanel" class="editor" @close="router.push(listLoc())" @cover="coverOpen = true" @history="router.push({ query: albumQuery({ view: 'history' }) })" /><LibSplit :label="tr('track list')" @move="moveTracks" /><section class="win tracks" aria-labelledby="ld-t"><div class="tb"><h2 id="ld-t">{{ tr('Tracks') }}</h2><span class="stripes"></span>
      <button type="button" class="wbtn txt sun add-tracks" :disabled="!!disabledReason" :title="disabledReason || undefined" @click="addTracks">
        <Icon name="upload" size="s" />{{ tr('Add tracks') }}
      </button>
    </div><LibTracks ref="tracksPanel" part="both" :move-reason="moveReason" @move="moveTrack = $event" /></section></template>
    <Modal v-if="editor.asks" :title="askTitle" role="alertdialog" led="warn" :closable="false" max-width="480px" describedby="ask-d" @close="editor.cancelAsks()"><div id="ask-d" class="col g10 ask-body"><p v-for="w in editor.asks" :key="w.kind">{{ serverMessage(w.message) }}</p></div><div class="ask-keys"><button type="button" class="key" @click="editor.cancelAsks()">{{ tr('Cancel') }}</button><button type="button" class="key sun" @click="editor.confirmAsks()">{{ tr(editor.askKey) }}</button></div></Modal>
  </main>
  <div v-if="droppingCover" class="art-drop" role="status">{{ editor.selected ? tr('Drop to change the track cover') : tr('Drop to change the album cover') }}</div>
  <LibMoveDialog v-if="moveTrack && editor.album" :album="editor.album" :track="moveTrack" :blocked="moveReason" @close="moveTrack = undefined" @moved="openMovedTrack" />
  <LibCoverDialog v-if="coverOpen && editor.album" :initial="initialCover" @close="coverOpen = false" />
  <Modal v-if="!phone && upload.open" :title="uploadTitle" title-id="du-t" :led="upload.active ? 'run blink' : undefined" max-width="640px" @close="closeUpload()">
    <LibUploadContent part="both" @open-album="openUploadedAlbum" />
  </Modal>
</template>

<style scoped>
.rs .art-drop { position: fixed; inset: 14px; z-index: 20; pointer-events: none; display: grid; place-items: center; padding: 18px; border: 2px dashed var(--sun-text); border-radius: 16px; background: var(--scrim); color: var(--sun-hi); text-align: center; font-size: 20px; font-weight: 600; }
.rs .wbtn.inbox-cap, .rs .wbtn.up-cap { position: relative; gap: 6px; } .rs .wbtn.inbox-cap .led { --c: var(--sun); width: 9px; height: 9px; } .rs .wbtn.up-cap .led { width: 9px; height: 9px; }
.rs .list { flex: 0 1 var(--list-w, 372px); }
.rs .list.wide, .rs .editor { flex: 1 1 0; }
.rs .tracks { flex: 0 1 var(--tracks-w, 322px); }
@media (min-width: 1101px) {
  .rs .lib-main .list { min-width: 280px; }
  .rs .lib-main .editor { min-width: 382px; }
  .rs .lib-main .tracks { min-width: 240px; }
}
@media (min-width: 720px) and (max-width: 1100px) {
  .rs .lib-main:has(> .tracks) { flex-wrap: nowrap; gap: 14px; }
  .rs .lib-main:has(> .tracks) .list { display: none; }
  .rs .lib-main > .win.tracks { flex: 0 0 clamp(240px, 36%, 322px) !important; }
  .rs .lib-main .editor { order: -1; }
}
.rs .lib-main.lib-drop > .win { outline: 2px dashed var(--sun); outline-offset: -4px; }
@media (max-width: 540px) { .rs .wbtn.up-cap { min-width: 38px; gap: 5px; padding: 0 6px; } .rs .wbtn.up-cap .up-lbl { display: none; } }
@media (max-width: 480px) { .rs .wbtn.inbox-cap { gap: 5px; padding: 0 7px; } }
</style>
