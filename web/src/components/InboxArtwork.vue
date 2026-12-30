<script setup lang="ts">
import { tr } from '../lib/i18n'
import { computed, ref, watch } from 'vue'
import { get } from '../api/client'
import type { CoverUpload } from '../api/types'
import { size } from '../lib/format'
import Cover from './Cover.vue'

const props = defineProps<{ url?: string; side: 'Before' | 'After'; label: string }>()
defineEmits<{ inspect: [url: string, label: string, event: MouseEvent] }>()
const url = computed(() => props.url)
const info = ref<CoverUpload>()
watch(url, async (src, _, cleanup) => {
  info.value = undefined
  if (!src) return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  const image = await get<CoverUpload>(src.split('?')[0] + '/info', controller.signal).catch(() => undefined)
  if (!controller.signal.aborted) info.value = image
}, { immediate: true })
const title = computed(() => props.label + ', ' + tr(props.side).toLowerCase())
</script>

<template>
  <div class="ib-art col g4 center sm">
    <strong>{{ tr(side) }}</strong>
    <button v-if="url" type="button" class="ib-cover-btn" :aria-label="tr('Inspect ') + title" @click="$emit('inspect', url, title, $event)"><Cover :url="url" :size="88" /></button>
    <span v-else class="ib-empty t2">{{ url === undefined ? tr('Unavailable') : side === 'Before' ? tr('No cover') : tr('Removed') }}</span>
    <template v-if="info">
      <span v-if="info.width && info.height">{{ info.width }} × {{ info.height }}</span>
      <span class="t2">{{ info.mime.slice(6).toUpperCase() }} · {{ size(info.size) }}</span>
    </template>
  </div>
</template>

<style scoped>
.rs .ib-art { align-items: center; }
.rs .ib-empty { display: grid; place-items: center; width: 88px; height: 88px; border: 1px dashed var(--line); }
.rs .ib-cover-btn { display: inline-flex; padding: 0; border: 0; border-radius: 3px; background: none; cursor: zoom-in; }
.rs .ib-cover-btn:hover .cv { filter: brightness(1.08); }
</style>
