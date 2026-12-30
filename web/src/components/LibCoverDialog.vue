<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { errorText, post, upload } from '../api/client'
import type { CoverUpload } from '../api/types'
import { useEditor } from '../stores/editor'
import Cover from './Cover.vue'
import CoverInput from './CoverInput.vue'
import { tr } from '../lib/i18n'
import Modal from './Modal.vue'

interface Choice { id: string; label: string; detail: string; preview: string; get?: () => Promise<Pick<CoverUpload, 'id'>> }

defineProps<{ initial?: File[] }>()
const emit = defineEmits<{ close: [] }>()
const editor = useEditor()
const albumId = editor.album?.id, track = editor.selected
let closed = false
onBeforeUnmount(() => { closed = true })
const uploaded = ref<Choice[]>([]), reading = ref(false), applying = ref(false), error = ref('')
const busy = computed(() => reading.value || applying.value || !!editor.saving || !!editor.deleting)

const damaged = computed(() => !track && editor.album?.issues.some((i) => i.kind === 'bad_cover'))
const noCover = computed(() => track ? !track.has_cover : editor.album?.issues.some((i) => i.kind === 'no_cover'))
const staged = computed(() => track ? editor.trackCovers[track.id] : editor.cover)
const picked = ref(staged.value ? 'staged' : 'current')
const stagedChoices = computed<Choice[]>(() => {
  const draft = staged.value
  if (!draft) return []
  const id = draft.upload
  return [{
    id: 'staged', label: draft.delete ? tr('Marked for removal') : tr('Staged cover'), detail: '',
    preview: draft.preview ?? '', ...(id ? { get: async () => ({ id }) } : {}),
  }]
})
const choices = computed<Choice[]>(() => [
  ...uploaded.value,
  ...stagedChoices.value,
  { id: 'current', label: noCover.value ? (track ? tr('No embedded cover') : tr('No cover')) : tr('Current cover'), detail: '',
    preview: track ? (noCover.value ? '' : `/api/library/tracks/${track.id}/cover?v=${encodeURIComponent(track.revision)}`) : editor.coverUrl },
  ...(editor.suggestions?.covers ?? []).map<Choice>((c) => ({ id: c.image, label: c.source, detail: `${c.confidence}%`, preview: `/api/library/remote/${c.image}`, get: () => post<CoverUpload>(`/api/library/remote/${c.image}/cover`) })),
])
const choice = computed(() => choices.value.find((c) => c.id === picked.value) ?? choices.value[0]!)
const isNew = computed(() => !!choice.value.get && picked.value !== 'staged')

function add(u: CoverUpload, label: string) {
  const id = 'upload-' + u.id
  uploaded.value = [{ id, label, detail: `${u.width} × ${u.height}`, preview: `/api/library/covers/${u.id}`, get: async () => u }, ...uploaded.value.filter((c) => c.id !== id)]
  picked.value = id
}
async function run(fn: () => Promise<void>) {
  if (busy.value) return
  applying.value = true; error.value = ''
  try { await fn() } catch (err) { error.value = errorText(err) } finally { applying.value = false }
}
async function choose(f: File) {
  error.value = ''
  add(await upload<CoverUpload>('/api/library/covers', f), f.name)
}
const repair = () => run(async () => add(await post<CoverUpload>(`/api/library/albums/${albumId}/cover/repair`), tr('Repaired cover')))
const apply = (alone: boolean) => run(async () => {
  if (!choice.value.get) return
  const u = await choice.value.get()
  if (closed || albumId !== editor.album?.id) return
  if (alone) await editor.saveCoverAlone(u.id, track?.id)
  else editor.stageCover({ upload: u.id, preview: `/api/library/covers/${u.id}` }, track?.id)
  emit('close')
})
function remove() {
  editor.stageCover(staged.value ? null : { delete: true }, track?.id)
  emit('close')
}
</script>

<template>
  <Modal :title="track ? tr('Track cover') : tr('Album cover')" title-id="dc-t" max-width="740px" @close="emit('close')">
    <div class="art-body">
      <div class="art-preview">
        <Cover :url="choice.preview" :size="302" big />
        <div class="two">
          <span class="ttl ell">{{ track ? track.title || track.path : editor.album?.title }}</span>
          <span class="sub ell">{{ track ? track.artist : editor.album?.artist }}</span>
        </div>
      </div>
      <div class="col g8 list">
        <CoverInput exclusive :initial="initial" :choose="choose" :disabled="applying || !!editor.saving || !!editor.deleting" @busy="reading = $event" />
        <div class="art-options col g8">
          <button v-for="c in choices" :key="c.id" type="button" class="lib-thumb" :aria-pressed="c.id === picked" :disabled="busy" @click="picked = c.id">
            <Cover :url="c.preview" :size="48" />
            <span class="two"><span class="ttl sm ell">{{ c.label }}</span><span v-if="c.detail" class="sub num">{{ c.detail }}</span></span>
          </button>
        </div>
        <button v-if="damaged" type="button" class="key block" :disabled="busy" @click="repair">{{ tr('Repair') }}</button>
      </div>
    </div>
    <p v-if="error" class="bad-text note-line" role="alert">{{ error }}</p>
    <p class="t2 sm note-line">{{ track ? tr('Only this track’s embedded picture will change. Navidrome may still show the folder cover.') : tr('Updates the folder cover and existing embedded covers. Individual track edits take priority.') }}</p>
    <div class="keys">
      <button v-if="(!noCover || staged) && !isNew" type="button" class="key flat" :disabled="busy" @click="remove">{{ staged ? tr('Revert cover') : tr('Delete') }}</button>
      <div class="art-save">
        <button type="button" class="key" :disabled="busy || !choice.get" @click="apply(true)">{{ tr('Save cover alone') }}</button>
        <button type="button" class="key sun" :disabled="busy || !isNew" @click="apply(false)">{{ track ? tr('Apply to track') : tr('Apply to album') }}</button>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.rs .art-body { display: grid; grid-template-columns: minmax(0, 302px) minmax(0, 1fr); gap: 22px; padding: 18px; }
.rs .art-preview { display: grid; gap: 12px; align-content: start; grid-template-columns: minmax(0, 1fr); }
.rs .art-preview :deep(.cv) { max-width: 100%; height: auto; aspect-ratio: 1; background: var(--win-2); }
.rs .art-preview :deep(img) { object-fit: contain; }
.rs .art-options { max-height: 232px; overflow: auto; padding: 2px; }
.rs .art-options .lib-thumb { flex: none; }
.rs .note-line { padding: 0 18px 14px; line-height: 1.45; }
.rs .keys, .rs .art-save { display: flex; flex-wrap: wrap; gap: 10px; }
.rs .keys { padding: 0 18px 18px; }
.rs .art-save { margin-left: auto; }
@media (max-width: 680px) {
  .rs .art-body { grid-template-columns: minmax(0, 1fr); gap: 14px; padding: 14px; }
  .rs .art-preview { justify-items: center; gap: 8px; text-align: center; }
  .rs .art-preview :deep(.cv) { width: min(100%, 27dvh); }
  .rs .art-preview .two { max-width: 100%; }
  .rs .art-options { max-height: 148px; }
  .rs .art-save { width: 100%; order: -1; }
  .rs .keys { padding: 0 14px 14px; gap: 6px; }
  .rs .keys .key { flex: 1; height: auto; min-height: 42px; white-space: normal; line-height: 1.2; padding-block: 8px; }
}
@media (max-width: 680px) and (max-height: 760px) {
  .rs .art-preview { display: flex; align-items: center; gap: 12px; text-align: left; }
  .rs .art-preview :deep(.cv) { width: 82px; flex: none; }
  .rs .art-body { gap: 10px; }
  .rs .art-options { max-height: 132px; }
}
</style>
