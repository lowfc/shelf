<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { errorText } from '../api/client'
import { coverAccept, coverFile, pasteKey, readCoverClipboard, useCoverTransfer } from '../lib/cover-input'
import { tr } from '../lib/i18n'
import { usePhone } from '../lib/async'
import Icon from './Icon.vue'

const props = defineProps<{
  initial?: File[]; exclusive?: boolean; disabled?: boolean
  choose: (file: File) => void | Promise<void>
}>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const phone = usePhone(), root = ref<HTMLElement>(), input = ref<HTMLInputElement>(), busy = ref(false), error = ref('')
let disposed = false
function active() {
  const node = root.value
  if (!node || disposed || node.closest('[inert]') || document.querySelector('dialog[open]')) return false
  const top = [...document.querySelectorAll('[aria-modal=true]')].at(-1)
  return !top || top.contains(node)
}
const dragging = useCoverTransfer(active, (files) => void take(files), props.exclusive)
async function take(files?: File[]) {
  if (busy.value || props.disabled || !active()) return
  busy.value = true; emit('busy', true); error.value = ''
  try {
    if (!files) {
      try { files = await readCoverClipboard() }
      catch { error.value = tr('Clipboard access is unavailable. Press {0} or choose a file.', pasteKey); return }
    }
    if (active() && !props.disabled) await props.choose(coverFile(files))
  } catch (err) { error.value = errorText(err) }
  finally { busy.value = false; if (!disposed) emit('busy', false) }
}
function chosen() {
  const files = Array.from(input.value?.files ?? [])
  if (input.value) input.value.value = ''
  if (files.length) void take(files)
}
onMounted(() => { if (props.initial?.length) void take(props.initial) })
onBeforeUnmount(() => {
  disposed = true
  if (busy.value) emit('busy', false)
})
</script>

<template>
  <div ref="root" class="art-input" :class="{ dragging }" :aria-busy="busy">
    <input ref="input" type="file" hidden :accept="coverAccept" :aria-label="tr('Upload a cover')" @change="chosen" />
    <div class="art-actions">
      <button type="button" class="key sm" :disabled="disabled || busy" @click="input?.click()"><Icon name="upload" size="s" />{{ tr('Choose file') }}</button>
      <button type="button" class="key sm" :disabled="disabled || busy" @click="take()"><Icon name="clipboard" size="s" />{{ tr('Paste') }}</button>
    </div>
    <p class="sm t2" role="status">{{ busy ? tr('Reading image…') : dragging ? tr('Drop the cover here') : phone ? tr('Drop a JPEG or PNG or tap Paste.') : tr('Drop a JPEG or PNG anywhere or press {0}', pasteKey) }}</p>
    <p v-if="error" class="bad-text sm" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.rs .art-input { display: grid; gap: 9px; padding: 14px; border: 1px dashed var(--edge); border-radius: 12px; text-align: center; }
.rs .art-input.dragging { border-color: var(--sun-text); background: var(--accent-soft); }
.rs .art-input p { line-height: 1.4; overflow-wrap: anywhere; }
.rs .art-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.rs .art-actions .key { flex: 1 1 auto; justify-content: center; }
</style>
