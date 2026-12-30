<script setup lang="ts">
import { tr } from '../lib/i18n'
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import type { Format, ItemStatus, Quality, Ref } from '../api/types'
import { defaultFormat, releaseFormats } from '../lib/formats'
import { percent } from '../lib/async'
import { useDownloads } from '../stores/downloads'
import { useSources } from '../stores/sources'
import DownloadAgain from './DownloadAgain.vue'
import FormatMenu from './FormatMenu.vue'
import Icon from './Icon.vue'

const props = defineProps<{ itemRef: Ref; catalog?: object; title: string; quality?: Quality; status?: ItemStatus; cover?: string; layout: 'phone' | 'wide' | 'narrow' | 'track' }>()
const downloads = useDownloads(), sources = useSources(), menu = ref(false), busy = ref(false)
const asking = ref(false)
const live = computed(() => downloads.liveStatus(props.itemRef, props.status, props.catalog ?? props.itemRef))
watch([() => live.value?.state, () => props.itemRef.source, () => props.itemRef.kind, () => props.itemRef.id], () => { asking.value = false })
const formats = computed(() => releaseFormats(sources.formats(props.itemRef.source), props.itemRef.kind, props.quality))
const fallback = computed(() => defaultFormat(formats.value))
const iconClass = computed(() => (props.layout === 'phone' ? 'big' : props.layout === 'track' ? 'sm flat' : 'sm'))

async function go(format?: Format, force = false) {
  asking.value = false
  menu.value = false; busy.value = true
  await downloads.queue(props.itemRef, { force: force || undefined, format: (format ?? fallback.value)?.id, title: props.title, cover: props.cover })
  busy.value = false
}
</script>

<template>
  <template v-if="live?.state === 'in_library'">
    <button type="button" class="key" :class="layout === 'wide' ? 'sm block' : ['icon', iconClass]" :disabled="busy" :aria-label="tr('Download again or change format for {0}. In library', title)" :title="tr('In library. Download again or change format')" @click="asking = true">
      <Icon v-if="layout !== 'wide'" name="check" :size="layout === 'phone' ? 'l' : 's'" /><template v-if="layout === 'wide'">{{ tr('Download again') }}</template>
    </button>
    <DownloadAgain v-if="asking" :title="title" :formats="formats" @close="asking = false" @confirm="go($event, true)" />
  </template>
  <RouterLink v-else-if="live?.state === 'running'" class="key icon px" :class="iconClass" :to="`/downloads/${live.download_id}`" :aria-label="tr('Downloading, {0} percent. Open the download', percent(live))">{{ percent(live) }}%</RouterLink>
  <RouterLink v-else-if="live?.state === 'queued'" class="key icon" :class="iconClass" :to="`/downloads/${live.download_id}`" :aria-label="tr('Queued. Open the download')"><Icon name="clock" /></RouterLink>
  <button v-else-if="layout === 'phone'" type="button" class="key sun icon big" :disabled="busy" :aria-label="tr('Download {0} in {1}', title, fallback?.label ?? '')" :title="tr('Download {0} in {1}', title, fallback?.label ?? '')" @click="go()">
    <Icon :name="live ? 'retry' : 'download'" size="l" />
  </button>
  <span v-else-if="layout === 'wide'" class="split block">
    <button type="button" class="key sm" :disabled="busy" :aria-label="tr('Download {0}', title)" @click="go()"><Icon name="download" size="s" />{{ live ? tr('Retry') : tr('Download') }}</button>
    <button type="button" class="key sm" :aria-label="tr('Choose format')" aria-haspopup="menu" :aria-expanded="menu" @click="menu = !menu"><Icon name="chevron" size="s" /></button>
    <FormatMenu v-if="menu" :formats="formats" :source="sources.name(itemRef.source)" @pick="go($event)" @close="menu = false" />
  </span>
  <button v-else type="button" class="key icon" :class="iconClass" :disabled="busy" :aria-label="tr('Download {0}', title)" :title="tr('Download {0}', title)" @click="go()"><Icon :name="live ? 'retry' : 'download'" size="s" /></button>
</template>

<style scoped>
.rs .key.big { width: 50px; height: 50px; }
@media (max-width: 719px) { .rs .key.sm.icon { width: 44px; height: 44px; } }
</style>
