<script setup lang="ts">
import { tr } from '../lib/i18n'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { backupWords, bulkFixes, ended, fixName, lineText, meterCells } from '../lib/bulk'
import { useNow } from '../lib/async'
import { clockSeconds, count, elapsed, size } from '../lib/format'
import { fixNote } from '../lib/notes'
import { useBulk } from '../stores/bulk'
import { useLibrary } from '../stores/library'
import Icon from './Icon.vue'
import LibTip from './LibTip.vue'
import Meter from './Meter.vue'

const bulk = useBulk(), library = useLibrary(), now = useNow(), log = ref<HTMLElement>()
onMounted(() => { if (!bulk.run) void bulk.load() })
watch(() => [library.total, library.query, library.filter, library.folder, library.source, library.type].join('\n'), () => { if (!bulk.run && bulk.all) void bulk.load() })

const albums = (fix: string) => bulk.preview?.fixes.find((f) => f.fix === fix)?.albums ?? 0
const gb = computed(() => ((bulk.preview?.bytes ?? 0) / 1e9).toFixed(1))
const ready = computed(() => bulk.fixes.length > 0 && (bulk.preview?.albums ?? 0) > 0 && !bulk.starting)
const run = computed(() => bulk.run), over = computed(() => !!run.value && ended(run.value))
const handled = computed(() => (run.value ? run.value.done + run.value.skipped + run.value.failed : 0))
const two = (n: number) => String(n).padStart(2, '0')
const took = computed(() => { const r = run.value; return r ? elapsed(Math.max(0, Math.round(((r.finished_at ? Date.parse(r.finished_at) : now.value) - Date.parse(r.created_at)) / 1000))) : '0:00' })
const cells = computed(() => (run.value ? meterCells(run.value) : { done: 0, failed: 0, total: 1 }))
const outcome = computed(() => {
  const r = run.value; if (!r) return ''
  if (r.reason === 'cancelled') return tr('The run was cancelled. What it wrote is in History as one step.')
  if (r.state === 'failed') return r.error || tr('The run stopped.')
  const sk = r.skipped + r.failed; return sk > 0 ? tr('{0} stayed as they were. The log says why.', count(sk, 'album')) : tr('The run is in History as one step.')
})
watch(() => run.value?.log.length, () => nextTick(() => log.value?.scrollTo({ top: log.value.scrollHeight })))
</script>

<template>
  <section class="win" :aria-labelledby="run ? 'ld-r' : 'ld-b'">
    <div class="tb"><h2 :id="run ? 'ld-r' : 'ld-b'">{{ tr('Bulk run') }}</h2><span class="stripes"></span><span v-if="run && !over" class="led rec blink" :title="tr('Running')"></span><button v-else type="button" class="wbtn" :aria-label="tr('Close the bulk run')" @click="bulk.close()"><Icon name="close" /></button></div>
    <template v-if="run">
      <div class="vscroll g14 pad">
        <div class="lcd tight" role="img" :aria-label="tr('{0} of {1} albums done, {2} elapsed', handled, run.total, took)">
          <div class="line g10"><span class="lcd-big num">{{ two(handled) }}/{{ two(run.total) }}</span><span class="lcd-l">{{ tr('ALBUMS DONE') }}</span><span class="lcd-l num end">{{ tr('{0} ELAPSED', took) }}</span></div>
          <div class="lcd-l"><span class="ell">{{ run.now ? tr('NOW: {0}', run.now.toUpperCase()) : run.fixes.map(fixName).join(', ').toUpperCase() }}</span></div>
        </div>
        <Meter :done="cells.done" :failed="cells.failed" :total="cells.total" :running="!over" :label="tr('{0} done, {1} skipped, {2} left', count(run.done, 'album'), run.skipped + run.failed, run.total - handled)" />
        <p class="t2">{{ over ? outcome : tr('A Save on another album waits for one album at most. The run shows in History as one step when it ends.') }}</p>
        <div ref="log" class="term run-log" role="log" :aria-label="tr('Run log')">
          <div v-for="l in run.log" :key="l.at + l.album"><span class="ts">{{ clockSeconds(l.at) }}</span>  <span :class="l.state === 'done' ? 'ok' : 'wn'">{{ lineText(l) }}</span></div>
          <div v-if="run.now">{{ run.now }}: {{ run.now_state === 'analyzing' ? 'measuring' : 'writing' }}</div>
        </div>
      </div>
      <div v-if="!over" class="lib-save"><span class="grow"></span><button type="button" class="key" :disabled="run.cancelling" @click="bulk.cancel()"><Icon name="stop" />{{ run.cancelling ? tr('Cancelling') : tr('Cancel') }}</button></div>
    </template>
    <template v-else>
      <div class="vscroll g14 pad">
        <div class="lib-bank" role="group" :aria-label="tr('Fixes to run')">
          <button v-for="f in bulkFixes" :key="f" type="button" class="rocker" role="switch" :aria-checked="bulk.fixes.includes(f)" :disabled="!albums(f) && !bulk.fixes.includes(f)" @click="bulk.toggleFix(f)">
            <span class="rk" aria-hidden="true">{{ tr('ON') }}<span class="rk-case"><span class="rk-paddle"></span></span>{{ tr('OFF') }}</span>
            <span class="rk-t"><span class="rk-name"><LibTip :title="fixName(f)" :note="fixNote(f)">{{ fixName(f) }}</LibTip></span><span class="rk-state num">{{ count(albums(f), 'album') }}</span></span>
          </button>
        </div>
        <div class="lib-sum"><div class="lcd"><span class="lcd-big num">{{ bulk.preview?.albums ?? 0 }}</span><span class="lcd-l">{{ tr('ALBUMS') }}</span></div><div class="lcd"><span class="lcd-big num">{{ bulk.preview?.files ?? 0 }}</span><span class="lcd-l">{{ tr('FILES') }}</span></div><div class="lcd"><span class="lcd-big num">{{ gb }}</span><span class="lcd-l">{{ tr('GB') }}</span></div></div>
        <p v-if="(bulk.preview?.bytes ?? 0) > 0" class="t2">{{ backupWords(size(bulk.preview!.bytes)) }}</p>
        <p v-if="bulk.error" class="bad-text" role="alert">{{ bulk.error }}</p>
        <div v-if="bulk.preview?.samples.length" class="rows samples" role="table" :aria-label="tr('Sample changes')">
          <div class="row thead g-smp flat" role="row"><span role="columnheader">{{ tr('Sample change') }}</span><span role="columnheader">{{ tr('Tag') }}</span><span role="columnheader">{{ tr('Before') }}</span><span role="columnheader">{{ tr('After') }}</span></div>
          <div v-for="s in bulk.preview.samples" :key="s.album + s.key" class="row g-smp" role="row"><span role="cell" class="ell">{{ s.album }}</span><span role="cell" class="mono ell tag">{{ s.key }}</span><span role="cell" class="t2 ell">{{ s.before || tr('Empty') }}</span><span role="cell" class="ell bold">{{ s.after || tr('Empty') }}</span></div>
        </div>
      </div>
      <div class="lib-save"><span class="t2 grow">{{ tr('The whole run is one undo step.') }}</span><button type="button" class="key sun" :disabled="!ready" @click="bulk.start()">{{ tr('Start') }}</button></div>
    </template>
  </section>
</template>

<style scoped>
.rs .end { margin-left: auto; } .rs .samples { border: 1px solid var(--ink); border-radius: 6px; overflow: hidden; }
.rs .tag { font-size: 12.5px; } .rs .run-log { flex: 1; min-height: 120px; max-height: 340px; }
</style>
