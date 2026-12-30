<script setup lang="ts">
import { actionName, tr } from '../lib/i18n'
import { computed } from 'vue'
import { useDownloads } from '../stores/downloads'
import { useSettings, type Density } from '../stores/settings'
import Icon from './Icon.vue'
import PartCard from './PartCard.vue'

const settings = useSettings(), downloads = useDownloads()
const levels = computed<{ id: Density; label: string; about: string }[]>(() => {
  const lists = downloads.enabled ? tr('search results, track lists and History') : tr('the album list, track lists and History')
  return [
    { id: 'comfortable', label: tr('Comfortable'), about: tr('Taller rows and larger covers in {0}.', lists) },
    { id: 'compact', label: tr('Compact'), about: tr('Shorter rows and smaller covers in {0}.', lists) },
  ]
})
const about = computed(() => levels.value.find((l) => l.id === settings.density)?.about)
const dlRows = [
  { at: '14:32', title: 'Low Tide Hymns', note: 'Northern Static', source: 'Qobuz', pill: 'done', result: 'Done', took: '1m 48s', size: '612 MB', retry: false },
  { at: '13:40', title: 'Paper Lanterns', note: 'The Quiet Arcade · 11 of 12 tracks', source: 'Apple Music', pill: 'partial', result: 'Done with errors', took: '3m 10s', size: '486 MB', retry: true },
]
const libRows = [
  { at: '12m ago', title: 'Save', note: 'By Alice · 10 tracks', tags: '4', pill: 'done', state: 'Saved', undo: true },
  { at: '2h ago', title: 'Save: cover', note: 'By Alice', tags: 'Cover', pill: 'done', state: 'Saved', undo: false },
]
</script>

<template>
  <PartCard :name="tr('Density')" :note="tr('In this browser')" :lines="[]">
    <div class="col g8 choice">
      <div class="segk block" role="radiogroup" :aria-label="tr('Density')">
        <button v-for="l in levels" :key="l.id" type="button" role="radio" :aria-checked="settings.density === l.id" @click="settings.density = l.id">{{ l.label }}</button>
      </div>
      <p class="t2 sm">{{ about }}</p>
    </div>
    <div class="col g4 preview" inert>
      <span class="px t3 small-h">{{ tr('Preview') }}</span>
      <div v-if="downloads.enabled" class="rows hist-rows sample">
        <div class="row thead g-hist"><span>{{ tr('Finished') }}</span><span>{{ tr('Title') }}</span><span class="opt">{{ tr('Source') }}</span><span class="opt">{{ tr('Kind') }}</span><span>{{ tr('Result') }}</span><span class="r opt">{{ tr('Took') }}</span><span class="r opt">{{ tr('Size') }}</span><span></span></div>
        <div v-for="s in dlRows" :key="s.title" class="row g-hist">
          <span class="t2 num sm">{{ tr(s.at) }}</span>
          <span class="two"><span class="ttl small"><span class="ell">{{ actionName(s.title) }}</span></span><span class="sub ell">{{ tr(s.note) }}</span></span>
          <span class="two opt"><span class="src">{{ s.source }}</span><span class="xs t3">{{ tr('Web') }}</span></span>
          <span class="t2 sm opt">{{ tr('Album') }}</span>
          <span><span class="pill" :class="s.pill">{{ tr(s.result) }}</span></span>
          <span class="r num t2 sm opt">{{ tr(s.took) }}</span><span class="r num t2 sm opt">{{ tr(s.size) }}</span>
          <span class="r"><span v-if="s.retry" class="key sm"><Icon name="retry" size="s" />{{ tr('Retry') }}</span></span>
        </div>
      </div>
      <div v-else class="rows sample">
        <div class="row thead g-ah"><span>{{ tr('When') }}</span><span>{{ tr('Change') }}</span><span class="r">{{ tr('Tags') }}</span><span>{{ tr('State') }}</span><span></span></div>
        <div v-for="s in libRows" :key="s.title" class="row g-ah">
          <span class="t2 num sm">{{ tr(s.at) }}</span>
          <span class="two"><span class="ttl small"><span class="ell">{{ actionName(s.title) }}</span></span><span class="sub ell">{{ tr(s.note) }}</span></span>
          <span class="num sm r">{{ tr(s.tags) }}</span>
          <span><span class="pill" :class="s.pill">{{ tr(s.state) }}</span></span>
          <span class="r"><span v-if="s.undo" class="key sm">{{ tr('Undo') }}</span></span>
        </div>
      </div>
    </div>
  </PartCard>
</template>

<style scoped>
.rs .preview { flex: 1 1 100%; }
.rs .sample { overflow: hidden; border: 1px solid var(--ink); border-radius: 6px; }
.rs .small { font-size: 14px; }
@media (min-width: 720px) { .rs .choice { flex: 1 1 320px; } }
</style>
