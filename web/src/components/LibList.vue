<script setup lang="ts">
import { actionName, tr } from '../lib/i18n'
import LocaleSwitch from './LocaleSwitch.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import type { LibraryAlbum } from '../api/types'
import { usePhone, usePopup } from '../lib/async'
import { albumCoverUrl } from '../lib/covers'
import { count, numberText } from '../lib/format'
import { blurInside, stepList } from '../lib/keys'
import { libraryTape } from '../lib/quality'
import { sourceName, sourceWords } from '../lib/source'
import { isGuide, issueName, releaseTypeName } from '../lib/tags'
import { useBulk } from '../stores/bulk'
import { useDownloads } from '../stores/downloads'
import { useLibrary, type LibrarySort } from '../stores/library'
import { useSettings } from '../stores/settings'
import Cover from './Cover.vue'
import Icon from './Icon.vue'
import Rotary from './Rotary.vue'
import ScrollMore from './ScrollMore.vue'
import SearchField from './SearchField.vue'

interface FilterEntry { label: string; filter: string; folder?: string; source?: string; type?: string; count: number }

const props = defineProps<{ current?: number; wide?: boolean }>()
const emit = defineEmits<{ upload: [] }>()
const phone = usePhone(), library = useLibrary(), bulk = useBulk(), downloads = useDownloads(), route = useRoute(), router = useRouter()
const settings = useSettings()
const canChooseView = computed(() => phone.value || (props.wide && !bulk.selecting))
const covers = computed(() => canChooseView.value && settings.covers)
const viewLabel = computed(() => covers.value ? tr('Show album list') : tr('Show album covers'))
const showSource = computed(() => !!downloads.enabled || (library.filters?.sources.length ?? 0) > 0 || library.albums.some((a) => !!a.source.id))
const menu = ref(false), pop = ref<HTMLElement>(), root = ref<HTMLElement>(), searchEl = ref<InstanceType<typeof SearchField>>(), row = ref(library.listCursor), lastOpen = ref(0)
const sorts = computed<{ id: LibrarySort; label: string }[]>(() => [{ id: 'album', label: tr('Album') }, { id: 'artist', label: tr('Artist') }, { id: 'year', label: tr('Year') }, { id: 'added', label: tr('Added') }])

const filterName = computed(() =>
  library.folder || (library.type ? releaseTypeName(library.type) : library.source === 'none' ? tr('No known source') : library.source ? (library.source === 'upload' ? actionName('Upload') : library.filters?.sources.find((s) => s.id === library.source)?.name ?? library.source) : ({ all: tr('All albums'), issues: tr('Problems'), guide: tr('Guide suggestions'), no_mbid: tr('No MusicBrainz ID') }[library.filter] ?? issueName(library.filter))),
)
const filterGroups = computed(() => {
  const f = library.filters; if (!f) return []
  const kinds = (g: boolean) => f.kinds.filter((k) => isGuide(k.name) === g && k.albums > 0).map<FilterEntry>((k) => ({ label: issueName(k.name), filter: k.name, count: k.albums }))
  return [
    { name: tr('Show'), entries: [{ label: tr('All albums'), filter: 'all', count: f.albums }, { label: tr('Problems'), filter: 'issues', count: f.issues }, { label: tr('Guide suggestions'), filter: 'guide', count: f.guide ?? 0 }] },
    { name: tr('Issues'), entries: kinds(false) },
    { name: tr('Guide'), entries: kinds(true) },
    { name: 'MusicBrainz', entries: [{ label: tr('No MusicBrainz ID'), filter: 'no_mbid', count: f.no_mbid }] },
    { name: tr('Sources'), entries: f.sources.length ? [...f.sources.map<FilterEntry>((s) => ({ label: sourceName(s), filter: 'all', source: s.id, count: s.albums })), ...(f.no_source > 0 ? [{ label: tr('No known source'), filter: 'all', source: 'none', count: f.no_source }] : [])] : [] },
    { name: tr('Release type'), entries: f.types.map<FilterEntry>((t) => ({ label: releaseTypeName(t.name), filter: 'all', type: t.name, count: t.albums })) },
    { name: tr('Folders'), entries: f.folders.map<FilterEntry>((d) => ({ label: d.name, filter: 'all', folder: d.name, count: d.albums })) },
  ].filter((g) => g.entries.length)
})
const isOn = (e: FilterEntry) => e.filter === library.filter && (e.folder ?? '') === library.folder && (e.source ?? '') === library.source && (e.type ?? '') === library.type
const pickFilter = (e: FilterEntry) => { library.setFilter(e.filter, e.folder, e.source, e.type); menu.value = false }
usePopup(menu, (t) => !!pop.value?.contains(t) || !!(t as HTMLElement | null)?.closest('.srcbtn'), (byEsc) => { menu.value = false; if (byEsc) root.value?.querySelector<HTMLElement>('.srcbtn')?.focus() }, () => pop.value?.querySelector('button')?.focus())

const firstIndex = computed(() => library.index && !library.index.ready && !library.albums.length)
const none = computed(() => !library.loading && !library.error && !library.albums.length && !firstIndex.value)
const noneWords = computed(() => { const q = library.appliedQuery; return q ? (library.filtering ? tr('Nothing under {0} matches "{1}".', filterName.value, q) : tr('Nothing matches "{0}".', q)) : library.filtering ? tr('Nothing under {0}.', filterName.value) : tr('The music folder holds no albums.') })

watch([() => props.current, () => library.albums], () => {
  if (props.current) {
    const idx = library.albums.findIndex((a) => a.id === props.current)
    if (idx >= 0) { row.value = idx; lastOpen.value = idx }
  } else if (row.value >= library.albums.length) {
    row.value = library.albums.length - 1
  }
}, { immediate: true })
const open = (a: LibraryAlbum) => router.push({ name: 'album', params: { id: a.id }, query: library.appliedQuery ? { q: library.appliedQuery } : undefined })
function step(by: -1 | 1, switchOpen: boolean): boolean {
  const openIndex = props.current ? library.albums.findIndex((a) => a.id === props.current) : -1
  const res = stepList(library.albums, by, { openIndex, cursor: row.value, lastOpenIndex: lastOpen.value, switchOpen })
  if (!res) return false
  blurInside(root.value)
  row.value = res.index
  if (res.open) void open(res.item)
  void nextTick(() => root.value?.querySelector<HTMLElement>('.lib-list .kc')?.scrollIntoView?.({ block: 'nearest' }))
  return true
}
function clearRow(): boolean {
  if (row.value < 0) return false
  row.value = -1
  return true
}
defineExpose({
  focusSearch: () => searchEl.value?.focus(), toggleFilter: () => (menu.value = !menu.value), step, clearRow,
  rowAlbumId: () => library.albums[row.value]?.id ?? null,
  openRow: () => { const a = library.albums[row.value]; if (!a) return false; void open(a); return true },
  pickRow: () => { const a = library.albums[row.value]; if (!a) return false; bulk.selecting = true; bulk.toggle(a.id); return true },
})
const albumRows = computed(() => library.albums.map((a) => ({
  a,
  tape: libraryTape(a.quality),
  cover: albumCoverUrl(a.id, a.cover_v),
  line: [a.artist, a.year || ''].filter(Boolean).join(' · '),
  problems: a.issues.filter((i) => !isGuide(i.kind)).length,
})))
const syncRouteQuery = (text: string) => {
  if (route.name !== 'library' && route.name !== 'album') return
  const next = text.trim(), cur = typeof route.query.q === 'string' ? route.query.q : undefined
  if ((next || undefined) === cur) return
  const { q: _q, ...rest } = route.query
  void router.replace({ query: next ? { ...rest, q: next } : rest })
}
const submitSearch = () => { syncRouteQuery(library.query); void library.load() }
const clearSearch = () => { syncRouteQuery(''); void library.clearSearch() }
const asked = () => (typeof route.query.q === 'string' ? route.query.q : undefined)
const queryDiffers = (q: string) => q.trim() !== library.query.trim() || q.trim() !== library.appliedQuery
watch(() => library.appliedQuery, syncRouteQuery)
watch(asked, (q) => {
  if (q === undefined) { if ((route.name === 'library' || route.name === 'album') && library.appliedQuery) syncRouteQuery(library.appliedQuery); return }
  if (!queryDiffers(q)) return
  library.query = q
  void library.load()
})
const albumList = () => root.value?.querySelector<HTMLElement>('.lib-list, .list-phone')
// When the editor opens, keep the same album in view in the narrower list.
watch(covers, () => {
  const panel = albumList()
  if (!panel) return
  const current = panel.querySelector<HTMLElement>('.cur, .kc')
  if (current) current.scrollIntoView?.({ block: 'nearest' })
  else panel.scrollTop = 0
}, { flush: 'post' })
onMounted(() => {
  const q = asked()
  if (q !== undefined && queryDiffers(q)) {
    library.query = q
    void Promise.allSettled([library.load(), library.loadFilters(), library.loadIndex()])
  } else {
    if (q === undefined && library.appliedQuery) syncRouteQuery(library.appliedQuery)
    void library.ensureLoaded()
  }
  void nextTick(() => { const el = albumList(); if (el) el.scrollTop = library.listScroll })
})
onBeforeUnmount(() => {
  library.listScroll = albumList()?.scrollTop ?? 0
  library.listCursor = row.value
  library.cancelSearch()
})
</script>

<template>
  <section ref="root" class="win" :class="{ wide }" aria-labelledby="lib-t">
    <div class="tb">
      <h1 id="lib-t">{{ tr('Library') }}</h1>
      <span v-if="!phone && library.total" class="lib-count num">{{ count(library.total, 'album') }}</span>
      <RouterLink v-if="!phone" class="wbtn txt" to="/library/playlists">{{ tr('Playlists') }}</RouterLink>
      <span class="stripes"></span>
      <span v-if="library.index?.indexing" class="led run blink" :title="tr('Indexing')"></span>
      <button v-if="phone" type="button" class="wbtn txt srcbtn" :aria-expanded="menu" aria-haspopup="menu" :aria-label="tr('Filter: {0}', filterName)" @click="menu = !menu"><span class="ell name">{{ library.filtering ? filterName : tr('All') }}</span><Icon name="chevron" class="chev" /></button>
      <button v-if="canChooseView" type="button" class="wbtn view-toggle" :aria-label="viewLabel" :title="viewLabel" @click="settings.covers = !settings.covers">
        <Icon :name="covers ? 'list' : 'grid'" />
      </button>
      <LocaleSwitch v-if="phone" />
      <slot name="caps" />
    </div>
    <div class="listing-tools">
      <div class="top">
        <SearchField ref="searchEl" :model-value="library.query" :label="tr('Search the library')" :placeholder="tr('Album, artist or track')" @update:model-value="library.search($event)" @submit="submitSearch" @clear="clearSearch">
          <template #after>
            <RouterLink v-if="phone" class="key tall playlists" to="/library/playlists">{{ tr('Playlists') }}</RouterLink>
            <button v-else type="button" class="key srcbtn tall" :aria-expanded="menu" aria-haspopup="menu" :aria-label="tr('Filter: {0}', filterName)" @click="menu = !menu"><span class="ell">{{ filterName }}</span><Icon name="chevron" /></button>
          </template>
        </SearchField>
        <div v-if="menu" ref="pop" class="pop filter-pop" role="menu" :aria-label="tr('Filter')">
          <template v-for="g in filterGroups" :key="g.name">
            <div class="pop-h">{{ g.name }}</div>
            <button v-for="e in g.entries" :key="e.label" type="button" role="menuitemradio" :aria-checked="isOn(e)" :class="{ hl: isOn(e) }" @click="pickFilter(e)">
              <span class="ck"><Icon v-if="isOn(e)" name="check" /></span><span class="ell">{{ e.label }}</span><span class="hint num">{{ numberText(e.count) }}</span>
            </button>
          </template>
        </div>
      </div>
      <div v-if="library.filter === 'issues'" class="rank t2">{{ tr('Most problems first') }}</div>
      <Rotary v-else :options="sorts" :model-value="library.sort" :label="tr('Sort by')" @update:model-value="library.setSort($event)" />
    </div>

    <div v-if="firstIndex" class="state"><div class="lcd tight"><div class="line g10"><span class="lcd-big num">{{ library.index?.read ?? 0 }}</span><span class="lcd-l">{{ tr('FILES READ') }}</span></div></div><p class="t2 center">{{ tr('Shelf is reading the music folder for the first time. Albums appear here when it ends.') }}</p></div>
    <div v-else-if="library.error" class="state"><p class="bad-text">{{ library.error }}</p><button type="button" class="key block" @click="library.load()">{{ tr('Try again') }}</button></div>
    <div v-else-if="none" class="state"><div class="lcd lcd-state"><div class="lcd-big">{{ tr('NO ALBUMS') }}</div><div v-if="library.filtering" class="lcd-l">{{ tr('FILTER: {0}', filterName.toUpperCase()) }}</div></div><p class="t2 center">{{ noneWords }}</p><button v-if="library.filtering || library.appliedQuery" type="button" class="key block" @click="library.clear()">{{ tr('Clear filter and search') }}</button><button v-else type="button" class="key sun block" @click="emit('upload')"><Icon name="upload" size="s" />{{ tr('Upload album') }}</button></div>

    <div v-else-if="covers" class="lib-list cover-grid" role="list" :aria-label="tr('Albums')">
      <div v-for="({ a, cover, line, problems }, n) in albumRows" :key="a.id" class="album-tile" :class="{ kc: !phone && n === row }" role="listitem">
        <button type="button" class="lib-open two" :title="[a.title, line].filter(Boolean).join(' · ')" @click="open(a)">
          <Cover :url="cover" :size="220" />
          <span class="ttl"><span class="ell">{{ a.title }}</span><span v-if="problems" class="led iss" role="img" :aria-label="count(problems, 'problem')"></span></span>
          <span class="sub ell">{{ line || count(a.tracks, 'track') }}</span>
          <span v-if="line" class="sr">{{ count(a.tracks, 'track') }}</span>
        </button>
      </div>
      <ScrollMore v-if="library.hasMore" class="more" :load="library.more" :count="library.albums.length" :busy="library.loading" />
    </div>

    <div v-else-if="phone" class="rows list-phone" role="list" :aria-label="tr('Albums')">
      <div v-for="{ a, tape, cover, line, problems } in albumRows" :key="a.id" class="row lib-prow" role="listitem">
        <Cover :url="cover" :size="62" />
        <button type="button" class="lib-open two" @click="open(a)"><span class="ttl"><span class="ell">{{ a.title }}</span></span><span class="sub ell">{{ line }} · {{ count(a.tracks, 'track') }}</span><span class="q"><span class="stk" :class="tape.cls">{{ tape.text }}</span><span v-if="sourceName(a.source)" class="sub">{{ sourceName(a.source) }}</span></span></button>
        <span v-if="problems && library.filter === 'issues'" class="num" role="img" :aria-label="count(problems, 'problem')">{{ problems }}</span>
        <span v-else-if="problems" class="led iss" role="img" :aria-label="tr('Has issues')"></span>
      </div>
      <ScrollMore v-if="library.hasMore" class="more" :load="library.more" :count="library.albums.length" :busy="library.loading" />
    </div>

    <div v-else class="lib-list" role="grid" :aria-label="tr('Albums')">
      <div v-if="bulk.selecting" class="lib-h top-h">
        <span class="num">{{ tr('{0} selected', numberText(bulk.count)) }}</span>
        <label class="low pick-all"><input class="lib-ck" type="checkbox" :checked="bulk.all" @change="bulk.toggleAll()" />{{ tr('Select all {0}', numberText(library.total)) }}</label>
      </div>
      <div class="row thead g-lib" :class="{ pick: bulk.selecting, 'no-src': !showSource }" role="row">
        <span v-if="bulk.selecting"></span><span role="columnheader"><span class="sr">{{ tr('Cover') }}</span></span><span role="columnheader">{{ tr('Album') }}</span>
        <span role="columnheader" class="lib-w">{{ tr('Artist') }}</span><span role="columnheader" class="lib-w">{{ tr('Year') }}</span><span role="columnheader" class="r lib-w">{{ tr('Tracks') }}</span>
        <span role="columnheader">{{ tr('Quality') }}</span><span v-if="showSource" role="columnheader" class="lib-w">{{ tr('Source') }}</span><span role="columnheader"><span class="sr">{{ tr('Issues') }}</span></span>
      </div>
      <div v-for="({ a, tape, cover, line, problems }, n) in albumRows" :key="a.id" class="row g-lib" :class="{ cur: a.id === current, kc: n === row, pick: bulk.selecting, 'no-src': !showSource }" role="row">
        <input v-if="bulk.selecting" class="lib-ck" type="checkbox" :checked="bulk.has(a.id)" :aria-label="tr('Select {0}', a.title)" @change="bulk.toggle(a.id)" />
        <Cover :url="cover" :size="46" />
        <button type="button" class="lib-open two" @click="open(a)"><span class="ttl"><span class="ell">{{ a.title }}</span></span><span class="sub ell lib-n">{{ line }}</span></button>
        <span class="sub ell lib-w">{{ a.artist }}</span><span class="t2 num sm lib-w">{{ a.year || '' }}</span><span class="t2 num sm r lib-w">{{ a.tracks }}</span>
        <span class="lib-q"><span class="stk" :class="tape.cls">{{ tape.text }}</span><span class="sub num lib-n">{{ [sourceName(a.source), count(a.tracks, 'track')].filter(Boolean).join(' · ') }}</span></span>
        <span v-if="showSource" class="sub ell lib-w lib-src" :title="a.source.id ? sourceWords(a.source) : tr('No known source')">{{ sourceName(a.source) || '—' }}</span>
        <span v-if="problems && library.filter === 'issues'" class="num" role="img" :aria-label="count(problems, 'problem')">{{ problems }}</span>
        <span v-else-if="problems" class="led iss" role="img" :aria-label="tr('Has issues')"></span>
      </div>
      <div v-if="library.hasMore" class="more"><ScrollMore :load="library.more" :count="library.albums.length" :busy="library.loading" /></div>
    </div>
  </section>
</template>

<style scoped>
.rs .view-toggle svg.i { width: 18px; height: 18px; }
.rs .cover-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(178px, 1fr)); gap: 24px 20px; padding: 20px; align-content: start; overflow-anchor: none; }
.rs.compact .cover-grid { grid-template-columns: repeat(auto-fill, minmax(136px, 1fr)); gap: 16px; }
.rs .cover-grid .more { grid-column: 1 / -1; }
.rs .album-tile, .rs .album-tile .lib-open { position: relative; min-width: 0; border-radius: 12px; }
.rs .album-tile .lib-open { width: 100%; }
.rs .album-tile .lib-open::after { border-radius: inherit; }
.rs .album-tile .lib-open:focus-visible::after, .rs .album-tile.kc { outline: 2px solid var(--focus); outline-offset: 4px; }
.rs .album-tile .cv { width: 100%; height: auto; aspect-ratio: 1; border-radius: 12px; margin-bottom: 8px; }
.rs .album-tile .lib-open:hover .ttl { color: var(--sun-text); }
.rs .album-tile .sub { font-size: 14px; }
@media (max-width: 719px) {
  .rs .cover-grid { grid-template-columns: repeat(auto-fill, minmax(min(150px, 45%), 1fr)); padding: 14px 12px; gap: 18px 12px; }
  .rs .album-tile .cv { margin-bottom: 6px; }
  .rs .album-tile .sub { font-size: 13px; }
}
.rs .listing-tools { display: flex; flex-direction: column; flex: none; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--line); }
.rs .listing-tools .rotary { padding: 0; }
.rs .lib-count { color: var(--text-3); font-size: 13px; margin-inline: 2px 8px; }
.rs .rank { padding: 8px 0; font-size: 13px; }
.rs .list .tb { border-bottom: 0; padding-bottom: 0; }
.rs .list #lib-t { font-size: 22px; }
@container albums (min-width: 860px) {
  .rs .listing-tools { flex-direction: row; align-items: center; gap: 24px; padding: 14px 20px 20px; }
  .rs .listing-tools .top { flex: 1; min-width: 0; }
  .rs .listing-tools .rotary { flex: 0 0 380px; }
  .rs .list .tb { min-height: 60px; padding: 16px 20px 0; }
  .rs .list #lib-t { font-size: 24px; }
  .rs .lib-list .g-lib { padding-inline: 20px; }
  .rs .lib-list .g-lib:not(.thead) .lib-w { font-size: 14px; }
}
@container albums (max-width: 590px) {
  .rs .lib-count, .rs .rotary :deep(.rot-title) { display: none; }
  .rs .rotary :deep(.rot-labels button) { padding-inline: 4px; font-size: 13px; }
}
.rs .list { container: albums / inline-size; }
.rs .top .playlists { padding-inline: 10px; }
/* Keep the filter above sticky rows when the container creates a stacking context. */
.rs .top { position: relative; z-index: 3; container: album-search / inline-size; }
.rs .top .srcbtn { max-width: 170px; }
.rs .filter-pop { top: calc(100% + 6px); right: 0; width: min(100%, 380px); max-height: clamp(120px, 100dvh - 244px, 520px); overflow-y: auto; scrollbar-width: thin; }
.rs .top-h { border-top: 0; } .rs .pick-all { display: inline-flex; align-items: center; gap: 8px; min-height: 30px; cursor: pointer; }
.rs .tb .srcbtn { flex: 0 1 auto; min-width: 0; }
.rs .name { max-width: 190px; }
.rs .state { flex: 1; display: flex; flex-direction: column; gap: 12px; padding: 12px; border-top: 1px solid var(--ink); }
/* Browser anchoring can move the restored scroll position as offscreen rows render. */
.rs .list-phone { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; scrollbar-width: none; }
.rs .lib-prow .two { gap: 3px; } .rs .lib-prow .q { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
.rs .more { padding: 12px; } .rs .list-phone .more { width: calc(100% - 24px); margin: 12px; padding: 0; }
@container albums (max-width: 540px) {
  .rs .tb :deep(.up-cap svg) { display: none; }
  .rs .tb { gap: 8px; } .rs .tb .stripes { min-width: 0; }
  .rs .tb :deep(.wbtn.txt) { padding-inline: 6px; }
  .rs .tb :deep(.wbtn)::after { inset: -6px -3px; }
}
@container albums (max-width: 450px) {
  .rs #lib-t { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
@container album-search (max-width: 422px) {
  .rs .top :deep(.slash) { display: none; }
  .rs .top :deep(.field) { gap: 2px; padding-inline: 8px 2px; }
  .rs .top .srcbtn { max-width: clamp(74px, 100% - 206px, 170px); padding-inline: 8px; gap: 4px; }
}
@container album-search (max-width: 341px) {
  .rs .top :deep(.field > svg) { display: none; }
  .rs .top :deep(.field input::placeholder) { font-size: 14px; }
  .rs .top :deep(.search-bar) { gap: 6px; }
  .rs .top .playlists { padding-inline: 6px; }
}
@container albums (max-width: 365px) {
  .rs .tb { padding-inline: 6px; gap: 6px; } .rs .tb > a { margin-right: auto; }
  .rs .tb .stripes { display: none; }
  .rs .tb :deep(.wbtn.txt) { padding-inline: 3px; letter-spacing: normal; }
}
@media (max-width: 719px) {
  .rs .listing-tools { padding: 10px 12px; }
  .rs .filter-pop { top: 0; right: 0; width: 100%; max-height: calc(100dvh - 180px); } }
@media (max-width: 480px) { .rs .has-inbox .tb { gap: 6px; } .rs .has-inbox .tb .stripes { display: none; } .rs .has-inbox .tb #lib-t { margin-right: auto; } .rs .has-inbox .tb .srcbtn { gap: 5px; padding: 0 7px; } }
@media (max-width: 360px) { .rs .tb { gap: 6px; } .rs .tb .stripes { display: none; } .rs .tb #lib-t { margin-right: auto; } .rs .tb .srcbtn { gap: 5px; padding: 0 7px; } }
@media (max-width: 340px) { .rs .has-inbox .tb #lib-t { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; } .rs .has-inbox .tb .srcbtn { margin-right: auto; } }
</style>
