<script setup lang="ts">
import { tr } from '../lib/i18n'
import { RouterLink } from 'vue-router'
import { useDownloads } from '../stores/downloads'
import { useSources } from '../stores/sources'
import Cover from './Cover.vue'
import Icon from './Icon.vue'

const downloads = useDownloads(), sources = useSources()
const two = (n: number) => String(n).padStart(2, '0')
</script>

<template>
  <div class="col g6">
    <div v-for="(d, i) in downloads.queued" :key="d.id" class="spine">
      <Cover class="band" :url="d.cover_url" :size="56" /><span class="no">{{ two(i + 1) }}</span>
      <RouterLink class="two plain" :to="`/downloads/${d.id}`"><span class="ttl"><span class="ell">{{ d.title || tr('Reading the item') }}</span></span><span class="sub ell">{{ [d.artist, sources.name(d.source), sources.formatLabel(d.source, d.format)].filter(Boolean).join(' · ') }}</span></RouterLink>
      <button type="button" class="key icon sm" :aria-label="tr('Cancel {0}', d.title)" @click="downloads.cancel(d.id)"><Icon name="close" /></button>
    </div>
  </div>
</template>

<style scoped>
.rs .g6 { gap: 6px; }
.rs .spine { display: grid; grid-template-columns: 14px 30px minmax(0, 1fr) auto; align-items: center; column-gap: 10px; min-height: 56px; padding-right: 8px; overflow: hidden; background: var(--box); border: 1px solid var(--line); border-radius: 9px; color: var(--box-ink); }
.rs .spine .band { align-self: stretch; width: 14px; height: auto; border: 0; border-right: 1px solid var(--ink); border-radius: 0; box-shadow: none; }
.rs .spine .no { font: 400 18px var(--disp); color: var(--box-ink); text-align: center; }
.rs .spine .two { padding: 4px 10px; }
.rs .spine :is(.ttl, .sub) { color: var(--box-ink); } .rs .spine .ttl { font-size: 14px; }
.rs .spine .key { --key-hl: rgba(255, 255, 255, .3); } .rs .spine .key.sm { width: 44px; height: 44px; }
</style>
