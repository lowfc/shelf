<script setup lang="ts">
import { serverMessage } from '../lib/messages'
import { tr } from '../lib/i18n'
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { count } from '../lib/format'
import { useDownloads } from '../stores/downloads'
import { useEditor } from '../stores/editor'
import { useStatus } from '../stores/status'
import Icon from './Icon.vue'

const downloads = useDownloads(), editor = useEditor(), status = useStatus()
const out = computed(() => editor.outcome)
const reason = computed(() => out.value?.reason ?? '')
const deleting = computed(() => !!out.value?.deleting)
const big = computed(() => ({ conflict: deleting.value ? tr('FOLDER CHANGED') : tr('FILES CHANGED'), locked: tr('LOCKED'), busy: tr('BUSY'), partial: tr('PARTLY DELETED') })[reason.value] ?? (deleting.value ? tr('DELETE FAILED') : tr('SAVE FAILED')))
const small = computed(() => ({ conflict: tr('SINCE YOU OPENED'), locked: tr('OWNED BY ANOTHER USER'), busy: tr('A DOWNLOAD IS RUNNING'), partial: tr('SEE BELOW') })[reason.value] ?? tr('SEE BELOW'))

const delWords: Record<string, string> = {
  conflict: 'The folder changed or went away after the album opened, so Shelf deleted nothing.',
  locked: "Shelf can't delete files or folders that belong to another user or group, so it deleted nothing. Match the folder's UID and GID to Shelf's user (10001:10001 by default in Docker), then press Delete again.",
  busy: 'A download is writing into this folder, so Shelf deleted nothing. Press Delete again when it ends.',
  partial: 'Shelf deleted some of the folder and stopped at a file it could not remove. Press Delete again for the rest.',
}
const saveWords: Record<string, string> = {
  conflict: 'Another tool changed these files after the album opened. Shelf wrote nothing. Reload reads the files again and keeps your staged changes.',
  locked: "Shelf can't write files that belong to another user or group, so it wrote nothing. Your staged changes stay. Match the folder's UID and GID to Shelf's user (10001:10001 by default in Docker), then press Save again.",
  busy: 'A download is writing into this folder. Your staged changes stay. Press Save again when it ends.',
}
const words = computed(() => (deleting.value ? (tr(delWords[reason.value] ?? 'Shelf deleted nothing.')) : (tr(saveWords[reason.value] ?? 'Your staged changes stay.'))))
const saved = computed(() => {
  const o = out.value; if (!o?.ok) return ''
  const what = o.changes > 0 ? tr('{0} on {1}.', count(o.changes, 'change'), count(o.tracks, 'track')) : tr('Cover saved.')
  return status.scan?.enabled ? tr('{0} Navidrome is scanning.', what) : what
})
</script>

<template>
  <div v-if="editor.saving || editor.deleting" class="lib-save" role="status">
    <div class="lcd row-lcd"><span class="led run blink"></span><span class="lcd-l">{{ editor.saving ? tr('SAVING {0} FILES', editor.saving.tracks || editor.readable.length) : tr('DELETING {0} FILES', editor.deleting?.deleted?.files ?? 0) }}</span></div>
  </div>
  <div v-else-if="out && !out.ok" class="not-saved" role="alert">
    <div class="tb"><span class="led" :class="['conflict', 'locked', 'busy'].includes(reason) ? 'warn' : 'bad'"></span><h3>{{ deleting ? (reason === 'partial' ? tr('Partly deleted') : tr('Not deleted')) : tr('Not saved') }}</h3><span class="stripes"></span><button type="button" class="wbtn" :aria-label="tr('Close')" @click="editor.outcome = null"><Icon name="close" /></button></div>
    <div class="col g12 pad">
      <div class="lcd lcd-state ns-lcd"><div class="lcd-big">{{ big }}</div><div class="lcd-l">{{ small }}</div></div>
      <div v-if="!['conflict', 'locked', 'busy'].includes(reason) && out.message" class="term">{{ serverMessage(out.message) }}</div>
      <p v-else-if="out.message && reason !== 'conflict'" class="t2 sm">{{ serverMessage(out.message) }}</p>
      <p class="t2">{{ words }}</p>
      <RouterLink v-if="reason === 'busy' && downloads.enabled" class="key block" to="/downloads">{{ tr('Open the download') }}</RouterLink>
      <button v-else-if="!deleting && reason === 'conflict'" type="button" class="key sun block" @click="editor.reload()">{{ tr('Reload album') }}</button>
      <button v-else-if="!deleting && reason !== 'locked'" type="button" class="key sun block" @click="editor.save()">{{ tr('Try again') }}</button>
    </div>
  </div>
  <div v-else-if="editor.staged > 0" class="lib-save" role="group" :aria-label="tr('Staged changes')">
    <div class="lcd"><span class="lcd-l">{{ editor.staged === 1 ? tr('1 CHANGE') : tr('{0} CHANGES', editor.staged) }}</span></div>
    <button type="button" class="key" @click="editor.discard()">{{ tr('Discard') }}</button>
    <button type="button" class="key sun" @click="editor.save()">{{ tr('Save') }}</button>
  </div>
  <div v-else-if="saved" class="saved" role="status">
    <span class="led ok"></span><span class="grow">{{ saved }}</span><button type="button" class="wbtn" :aria-label="tr('Close')" @click="editor.outcome = null"><Icon name="close" /></button>
  </div>
</template>

<style scoped>
.rs .row-lcd { flex-direction: row; align-items: center; justify-content: flex-start; gap: 10px; }
.rs .not-saved { flex: none; max-height: 60%; overflow-y: auto; border-top: 1px solid var(--ink); }
.rs .ns-lcd { min-height: 72px; }
.rs .ns-lcd .lcd-big { font-size: 26px; }
.rs .saved { flex: none; display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: var(--win-2); border-top: 1px solid var(--ink); }
</style>
