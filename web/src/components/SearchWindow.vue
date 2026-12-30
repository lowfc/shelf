<script setup lang="ts">
import { noun, tr } from '../lib/i18n'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import type { Item, SearchType, Source } from '../api/types'
import { downloadable, itemKey, rowLine, sourceLamp, sourceState, stateText, useNow, usePhone } from '../lib/async'
import { duration } from '../lib/format'
import { blurInside } from '../lib/keys'
import { tapes } from '../lib/quality'
import { useDownloads } from '../stores/downloads'
import { typeWords, useSearch, type SourceResults } from '../stores/search'
import { useSources } from '../stores/sources'
import SetupLink from './SetupLink.vue'
import Cover from './Cover.vue'
import DownloadDeck from './DownloadDeck.vue'
import Icon from './Icon.vue'
import ItemAction from './ItemAction.vue'
import ItemPanel from './ItemPanel.vue'
import Rotary from './Rotary.vue'
import ScrollMore from './ScrollMore.vue'
import SearchField from './SearchField.vue'

const props = defineProps<{ narrow: boolean; cursor: number }>()
const emit = defineEmits<{ go: [string]; open: [Item]; artist: [string]; 'update:cursor': [number]; type: [SearchType] }>()
const phone = usePhone(), search = useSearch(), sources = useSources(), downloads = useDownloads(), now = useNow()
const field = ref<InstanceType<typeof SearchField>>(), resRoot = ref<HTMLElement>(), sourcesOpen = ref(false), rateStart = ref(Date.now())
let typing: ReturnType<typeof setTimeout> | undefined
const types = computed<{ id: SearchType; label: string }[]>(() => [{ id: 'album', label: tr('Albums') }, { id: 'track', label: tr('Tracks') }, { id: 'artist', label: tr('Artists') }, { id: 'playlist', label: tr('Playlists') }])

const onInput = (v: string) => { search.query = v; clearTimeout(typing); typing = setTimeout(() => emit('go', search.query.trim()), 400) }
const enter = () => {
  clearTimeout(typing)
  const text = search.query.trim()
  if (text && text === search.ran && (search.failed.length > 0 || search.link?.error)) { void search.submit(); return }
  emit('go', text)
}
const clear = () => { clearTimeout(typing); search.clear(); emit('go', ''); void nextTick(() => field.value?.focus()) }
const paste = async () => { try { search.query = (await navigator.clipboard.readText()).trim(); enter() } catch { field.value?.focus() } }
watch(() => [search.ran, search.type], () => clearTimeout(typing))
onBeforeUnmount(() => clearTimeout(typing))
defineExpose({ focus: () => field.value?.focus(), blurRows: () => blurInside(resRoot.value) })

const isOff = (s: Source) => search.off.includes(s.id)
const srcWords = computed(() => !search.on.length ? tr('No sources') : search.on.length === sources.enabled.length ? tr('All sources') : search.on.length === 1 ? tr('{0} only', search.on[0]!.name) : tr('{0} sources', search.on.length))
const words = computed(() => typeWords[search.type]), shown = computed(() => tr('{0} of {1} {2}', search.items.length, search.total, noun(search.total, words.value.one)))
const names = computed(() => search.on.map((s) => s.name).join(tr(' and '))), hasResults = computed(() => search.items.length > 0)
const answered = computed(() => search.results.filter((r) => !r.error && !r.loading)), waitingOn = computed(() => search.results.filter((r) => r.loading).map((r) => sources.name(r.id)).join(tr(' and ')))
const setupSource = computed(() => sources.list.find((s) => !s.enabled && s.health.message && search.link?.error === s.health.message))
const firstRun = computed(() => sources.noneReady && sources.list.length > 0 && !search.ran), othersOff = computed(() => sources.enabled.filter((s) => search.off.includes(s.id)))
const limited = computed(() => search.failed.find((r) => r.rateLimited))
watch(limited, (v) => { if (v) rateStart.value = Date.now() })
const rateLeft = computed(() => Math.max(0, 60 - Math.floor((now.value - rateStart.value) / 1000)))
const reason = (r: SourceResults) => { const n = sources.name(r.id); return r.error.startsWith(`${n}: `) ? r.error.slice(n.length + 2) : r.error }
const fromOthers = () => { const o = answered.value.map((x) => sources.name(x.id)); return o.length ? tr('Results come from {0} only.', o.join(tr(' and '))) : '' }
const heading = computed(() => ({ album: tr('Album'), track: tr('Track'), artist: tr('Artist'), playlist: tr('Playlist') })[search.type])
const grid = computed(() => (props.narrow ? 'g-res-n' : 'g-res'))
const coverSize = (it: Item) => (it.ref.kind === 'track' ? 48 : it.ref.kind === 'artist' ? 56 : 62)
const searchRows = computed(() => search.items.map((it) => ({
  it,
  key: itemKey(it),
  canDownload: downloadable(it),
  tapes: tapes(it.quality),
  status: stateText(downloads.liveStatus(it.ref, it.status, it.ref)),
  sourceName: sources.name(it.ref.source),
  line: rowLine(it, !phone.value),
  coverSize: coverSize(it),
})))
watch(() => props.cursor, () => void nextTick(() => resRoot.value?.querySelector('.row.cur')?.scrollIntoView?.({ block: 'nearest' })))
</script>

<template>
  <section class="win" :class="{ 'page-main': !phone }" :aria-label="tr('Search')">
    <div class="tb">
      <h1>{{ tr('Search') }}</h1><span class="stripes"></span>
      <span v-if="!phone && hasResults" class="on-tb num">{{ shown }}</span>
      <button v-if="phone && !search.link" type="button" class="srcbtn wbtn txt" :aria-expanded="sourcesOpen" aria-controls="sources" :aria-label="tr('Sources: {0}', srcWords)" @click="sourcesOpen = !sourcesOpen"><span class="ell">{{ srcWords }}</span><span class="lamps" aria-hidden="true"><span v-for="s in sources.list" :key="s.id" class="led" :class="sourceLamp(s, isOff(s))"></span></span><Icon name="chevron" class="chev" /></button>
    </div>
    <div class="col g10 pad" :class="{ 'src-top': phone }">
      <SearchField ref="field" :model-value="search.query" :label="tr('Search, or paste a Qobuz or Apple Music link')" :placeholder="firstRun ? tr('Set up a source to search') : phone ? tr('Search or paste a link') : tr('Search, or paste a Qobuz or Apple Music link')" :disabled="firstRun" @update:model-value="onInput" @submit="enter" @clear="clear">
        <template #after>
          <button v-if="phone && !search.query && !firstRun" type="button" class="key icon tall" :aria-label="tr('Paste a link')" :title="tr('Paste a link')" @click="paste"><Icon name="paste" size="l" /></button>
          <button v-if="!phone" type="button" class="srcbtn key tall" :aria-expanded="sourcesOpen" aria-controls="sources" :aria-label="tr('Sources: {0}', srcWords)" @click="sourcesOpen = !sourcesOpen"><span>{{ srcWords }}</span><span class="lamps" aria-hidden="true"><span v-for="s in sources.list" :key="s.id" class="led" :class="sourceLamp(s, isOff(s))"></span></span><Icon name="chevron" class="chev" /></button>
        </template>
      </SearchField>
      <div v-if="sourcesOpen" id="sources" class="rockers" role="group" :aria-label="tr('Sources to search')">
        <div v-for="s in sources.list" :key="s.id" class="source-choice">
          <button type="button" class="rocker" role="switch" :aria-checked="s.enabled && !isOff(s)" :disabled="!s.enabled" @click="search.toggle(s.id)"><span class="rk" aria-hidden="true">{{ tr('ON') }}<span class="rk-case"><span class="rk-paddle"></span></span>{{ tr('OFF') }}</span><span class="rk-t"><span class="rk-name">{{ s.name }}</span><span class="rk-state"><span class="led" :class="sourceLamp(s, isOff(s))"></span>{{ sourceState(s, isOff(s)) }}</span></span></button>
          <SetupLink v-if="!s.enabled" :part="s.id" :name="s.name" />
        </div>
        <p v-if="!phone" class="t2 sm about">{{ tr('Shelf searches every enabled source and shows the results in one list.') }}</p>
      </div>
    </div>
    <Rotary v-if="!search.link && !firstRun" :options="types" :model-value="search.type" :label="tr('Type')" @update:model-value="emit('type', $event)" />
    <div class="vscroll fill">
      <div v-if="firstRun" class="col g12 pad">
        <div class="lcd lcd-state"><div class="lcd-big">{{ tr('NO SOURCE READY') }}</div><div class="lcd-l">{{ tr('SET UP QOBUZ OR APPLE MUSIC') }}</div></div>
        <section v-for="s in sources.list" :key="s.id" class="panel col g10">
          <div class="smod-h"><span class="led" :class="sourceLamp(s)"></span><h2>{{ s.name }}</h2><span class="sub">{{ s.enabled ? s.health.message : tr('Not set up') }}</span></div>
          <SetupLink v-if="!s.enabled" :part="s.id" :name="s.name" />
          <p v-else-if="s.id === 'qobuz'" class="t2 sm">{{ tr('Put your Qobuz user auth token in') }} <code class="mono">SHELF_QOBUZ_TOKEN</code> {{ tr('and restart Shelf.') }}</p>
          <template v-else-if="s.id === 'applemusic'"><p class="t2 sm">{{ tr('Sign the wrapper in with your Apple ID on Status.') }}</p><RouterLink class="key sun block" to="/status?signin=1"><Icon name="user" />{{ tr('Sign in to Apple Music') }}</RouterLink></template>
          <p v-else-if="s.health.message" class="t2 sm">{{ s.health.message }}</p>
        </section>
      </div>
      <div v-else-if="search.noSources && !search.link" class="empty"><h2>{{ tr('No sources on') }}</h2><p>{{ tr('Turn on at least one source to search.') }}</p></div>
      <div v-else-if="search.link" class="pad">
        <div v-if="search.link.loading" class="lcd line g10 busy"><span class="led run blink"></span><span class="lcd-l">{{ tr('READING THE LINK') }}</span></div>
        <ItemPanel v-else-if="search.link.item" :inline-item="search.link.item" @open="emit('open', $event)" @artist="emit('artist', $event)" />
        <div v-else class="col g12"><div v-if="setupSource" class="lcd lcd-state"><div class="lcd-big">{{ tr('NOT SET UP') }}</div><div class="lcd-l">{{ setupSource.name.toUpperCase() }}</div></div><div v-else class="lcd lcd-state"><div class="lcd-big">{{ tr('UNKNOWN LINK') }}</div><div class="lcd-l">{{ tr('NOT A LINK SHELF CAN READ') }}</div></div><p class="t2 center">{{ search.link.error }}</p><SetupLink v-if="setupSource" :part="setupSource.id" :name="setupSource.name" /><button type="button" class="key block" @click="clear">{{ tr('Clear') }}</button></div>
      </div>
      <div v-else-if="!search.ran" class="col g12 pad">
        <div class="empty"><h2>{{ tr('Search {0}', names) }}</h2><p>{{ tr('Type an album, an artist or a track, or paste a link from either app.') }}</p></div>
        <template v-if="phone"><DownloadDeck v-for="d in downloads.running" :key="d.id" :download="d" /></template>
      </div>
      <template v-else>
        <div v-if="search.loading && !hasResults" class="col g12 pad">
          <div class="lcd line g10 busy"><span class="led run blink"></span><span class="lcd-l">{{ tr('SEARCHING {0}', waitingOn.toUpperCase()) }}</span></div>
          <div class="col g12" aria-busy="true"><span class="sr">{{ tr('Loading results') }}</span><div v-for="n in 3" :key="n" class="line g12"><span class="sk cover"></span><span class="col g8 grow"><span class="sk w80"></span><span class="sk w50"></span></span></div></div>
        </div>
        <template v-else>
          <div v-for="r in hasResults ? search.failed : []" :key="r.id" class="note warn" role="status"><span class="led" :class="r.rateLimited ? 'warn' : 'bad'"></span><p>{{ r.error }}. {{ fromOthers() }} <RouterLink to="/status">{{ tr('Status') }}</RouterLink></p></div>
          <template v-if="hasResults">
            <div v-if="phone" class="rows" role="list" :aria-label="tr(words.many)">
              <div v-for="{ it, key, canDownload, tapes: itemTapes, status: st, sourceName, line, coverSize: cs } in searchRows" :key="key" class="row g-ph" :class="`k-${it.ref.kind}`" role="listitem">
                <Cover :url="it.cover_url" :size="cs" :round="it.ref.kind === 'artist'" />
                <button type="button" class="two ttl-btn open" @click="emit('open', it)">
                  <span class="ttl"><span class="ell">{{ it.title }}</span><span v-if="it.version" class="ver">{{ it.version }}</span><span v-if="it.explicit" class="e" :title="tr('Explicit')">E</span></span>
                  <span class="sub line g8"><span class="ell">{{ line }}</span><span class="src">{{ sourceName }}</span></span>
                  <span v-if="canDownload" class="line g10 extra"><span v-if="itemTapes.length" class="stks"><span v-for="t in itemTapes" :key="t.text" class="stk" :class="t.cls">{{ t.text }}</span></span><span v-if="it.ref.kind === 'track'" class="t2 num sm">{{ duration(it.duration) }}</span><span v-if="st" class="st"><span class="led" :class="st.led"></span>{{ st.text }}</span></span>
                </button>
                <ItemAction v-if="canDownload" :item-ref="it.ref" :title="it.title" :quality="it.quality" :status="it.status" :cover="it.cover_url" layout="phone" />
                <button v-else type="button" class="key flat icon go" :aria-label="tr('Open {0} on {1}', it.title, sourceName)" @click="emit('open', it)"><Icon name="next" /></button>
              </div>
            </div>
            <div v-else ref="resRoot" class="rows res-wrap" role="grid" :aria-label="tr(words.many)">
              <div class="row thead" :class="grid" role="row"><span role="columnheader"><span class="sr">{{ tr('Cover') }}</span></span><span role="columnheader">{{ heading }}</span><span role="columnheader" class="r w">{{ search.type === 'album' || search.type === 'playlist' ? tr('Tracks') : '' }}</span><span role="columnheader" class="r w">{{ search.type === 'artist' ? '' : tr('Length') }}</span><span role="columnheader">{{ search.type === 'artist' ? '' : tr('Quality') }}</span><span role="columnheader">{{ tr('Status') }}</span><span role="columnheader"><span class="sr">{{ tr('Download') }}</span></span><span role="columnheader" class="w"><span class="sr">{{ tr('Link') }}</span></span></div>
              <div v-for="({ it, key, canDownload, tapes: itemTapes, status: st, sourceName, line }, i) in searchRows" :key="key" class="row" :class="[grid, { cur: i === cursor }]" role="row" :aria-selected="i === cursor" @click="emit('update:cursor', i)">
                <span role="gridcell"><Cover :url="it.cover_url" :size="46" :round="it.ref.kind === 'artist'" /></span>
                <span role="gridcell" class="two"><button type="button" class="ttl ttl-btn" @click="emit('open', it)"><span class="ell">{{ it.title }}</span><span v-if="it.version" class="ver">{{ it.version }}</span><span v-if="it.explicit" class="e" :title="tr('Explicit')">E</span></button><span class="sub line g10"><span class="ell">{{ line }}</span><span class="src">{{ sourceName }}</span></span></span>
                <span role="gridcell" class="r num t2 w">{{ it.ref.kind === 'album' || it.ref.kind === 'playlist' ? it.track_count : '' }}</span>
                <span role="gridcell" class="r num t2 w">{{ duration(it.duration) }}</span>
                <span role="gridcell"><span v-if="itemTapes.length" class="stks"><span v-for="t in itemTapes" :key="t.text" class="stk" :class="t.cls">{{ t.text }}</span></span></span>
                <span role="gridcell"><span v-if="st" class="st"><span class="led" :class="st.led"></span>{{ st.text }}</span></span>
                <span role="gridcell"><ItemAction v-if="canDownload" :item-ref="it.ref" :title="it.title" :quality="it.quality" :status="it.status" :cover="it.cover_url" :layout="narrow ? 'narrow' : 'wide'" /><button v-else type="button" class="key sm" :aria-label="tr('Open {0}', it.title)" @click="emit('open', it)">{{ tr('Open') }}</button></span>
                <span role="gridcell" class="w"><a v-if="it.url" class="key sm icon flat" :href="it.url" target="_blank" rel="noreferrer" :aria-label="tr('Open on {0}', sourceName)"><Icon name="open" size="s" /></a></span>
              </div>
            </div>
            <div class="line g12 between pad wrap"><span v-if="phone" class="t3 sm num">{{ shown }}</span><span v-else class="t3 sm">{{ tr('↑ ↓ move · Enter opens · Esc closes · / searches · ? keys') }}</span><ScrollMore v-if="search.hasMore" class="grow" :load="search.loadMore" :count="search.items.length" :busy="search.loading" /></div>
          </template>
          <div v-else-if="limited" class="col g12 pad">
            <div class="vu" role="img" :aria-label="tr('Wait: {0} seconds left', rateLeft)"><div class="vu-face"><svg viewBox="0 0 200 120" aria-hidden="true"><path class="arc" d="M29.29 65.74 A110 110 0 0 1 170.71 65.74" /><path class="ticks" d="M27.36 63.44 A113 113 0 0 1 172.64 63.44" /><path class="ticks major" d="M25.76 61.52 A115.5 115.5 0 0 1 174.24 61.52" /><text class="vn" x="16.4" y="54.4">0</text><text class="vn" x="55.5" y="31.8">15</text><text class="vn" x="100" y="24">30</text><text class="vn" x="144.5" y="31.8">45</text><text class="vn" x="183.6" y="54.4">60</text><g :transform="`rotate(${(rateLeft / 60) * 80 - 40} 100 150)`"><line class="needle" x1="100" y1="150" x2="100" y2="34" /></g><path class="hub" d="M78 120 A22 22 0 0 1 122 120 Z" /></svg></div></div>
            <p class="center bold">{{ limited.error }}</p><p class="t2 sm center">{{ tr('Downloads already running carry on.') }}</p><button type="button" class="key block" @click="search.submit()">{{ tr('Try again') }}</button>
          </div>
          <div v-else-if="search.failed.length" class="col g12 pad"><template v-for="r in search.failed" :key="r.id"><div class="lcd lcd-state"><div class="lcd-big">{{ reason(r).toUpperCase() }}</div><div class="lcd-l">{{ sources.name(r.id).toUpperCase() }}</div></div><p class="t2 center">{{ tr('{0} can\'t search right now. {1}', sources.name(r.id), fromOthers()) }}</p></template><RouterLink class="key block" to="/status">{{ tr('Open Status') }}</RouterLink></div>
          <div v-else class="col g12 pad"><div class="lcd lcd-state"><div class="lcd-big">{{ tr('NO RESULTS') }}</div><div class="lcd-l">{{ tr('0 {0} ON {1}', tr(words.many).toUpperCase(), names.toUpperCase()) }}</div></div><p class="t2 center">{{ tr('Nothing found for "{0}". Check the spelling', search.ran) }}<template v-if="othersOff[0]">{{ tr(', or look on {0}', othersOff[0].name) }}</template>.</p><button v-if="othersOff[0]" type="button" class="key block" @click="search.toggle(othersOff[0].id)">{{ tr('Search {0}', othersOff[0].name) }}</button></div>
        </template>
      </template>
    </div>
    <span class="sr" role="status">{{ hasResults ? shown : '' }}</span>
  </section>
</template>

<style scoped>
.rs .fill { flex: 1; min-height: 0; } .rs .busy { flex: none; } .rs .src-top .rockers { order: -1; }
.rs .cover { width: 52px; height: 52px; } .rs .w80 { width: 80%; } .rs .w50 { width: 55%; } .rs .note { margin: 0 12px 12px; }
.rs .srcbtn .lamps { display: inline-flex; gap: 6px; margin-left: 2px; } .rs .srcbtn .chev { width: 16px; height: 16px; transition: transform .2s ease; } .rs .srcbtn[aria-expanded="true"] .chev { transform: rotate(180deg); }
.rs .tb .srcbtn { flex: 0 1 auto; min-width: 0; }
@media (max-width: 380px) { .rs .tb { gap: 6px; } .rs .tb .stripes { display: none; } .rs .tb h1 { margin-right: auto; } .rs .tb .srcbtn { gap: 5px; padding: 0 7px; } }
.rs .source-choice { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.rs .rockers { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; padding: 8px 10px; background: var(--win-2); border: 1px solid var(--ink); border-radius: 10px; }
.rs .about { margin-left: auto; max-width: 320px; } .rs .res-wrap { container-type: inline-size; }
.rs .g-res .ver, .rs .g-res .src { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.rs .g-res .ver { flex-shrink: 100; }
.rs .g-res .src { display: block; }
.rs .g-res .src::before { margin-right: 8px; }
@container (max-width: 900px) { .rs .g-res { grid-template-columns: var(--cv) minmax(0, 1fr) 130px 124px var(--result-action); } .rs .g-res .w { display: none; } }
.rs .g-res-n { grid-template-columns: var(--cv) minmax(140px, 1fr) 130px 124px 46px; }
.rs .open { gap: 3px; color: inherit; } .rs .extra { flex-wrap: wrap; row-gap: 4px; margin-top: 4px; }
.rs .g-ph.k-track { grid-template-columns: 48px minmax(0, 1fr) 50px; } .rs .g-ph.k-artist { grid-template-columns: 56px minmax(0, 1fr) 50px; } .rs .key.go { width: 50px; height: 50px; }
.rs .vu { display: flex; align-self: center; width: 100%; max-width: 290px; }
.rs .vu-face { width: 100%; background: var(--vu-face); border-radius: 12px; }
.rs .vu svg { display: block; width: 100%; height: auto; } .rs .vu .arc { fill: none; stroke: var(--vu-ink); stroke-width: 1.4; }
.rs .vu .ticks { fill: none; stroke: var(--vu-ink); stroke-width: 6; stroke-dasharray: 1.2 6.689; stroke-dashoffset: .6; } .rs .vu .ticks.major { stroke-width: 11; stroke-dasharray: 1.8 38.52; stroke-dashoffset: .9; }
.rs .vu .vn { fill: var(--vu-ink); font: 700 12px var(--label); text-anchor: middle; } .rs .vu .needle { stroke: var(--sun); stroke-width: 1.6; stroke-linecap: round; } .rs .vu .hub { fill: var(--sun); }
</style>
