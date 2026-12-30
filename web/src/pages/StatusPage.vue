<script setup lang="ts">
import { tr } from '../lib/i18n'
import LocaleSwitch from '../components/LocaleSwitch.vue'
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Source, WrapperState } from '../api/types'
import SetupLink from '../components/SetupLink.vue'
import AccountSettings from '../components/AccountSettings.vue'
import AgentsPanel from '../components/AgentsPanel.vue'
import BuildInfo from '../components/BuildInfo.vue'
import DensityChoice from '../components/DensityChoice.vue'
import Icon from '../components/Icon.vue'
import LogView from '../components/LogView.vue'
import NoticeChoice from '../components/NoticeChoice.vue'
import NoticeSlot from '../components/NoticeSlot.vue'
import PartCard from '../components/PartCard.vue'
import SignIn from '../components/SignIn.vue'
import { sourceLamp, useMinute, usePhone } from '../lib/async'
import { ago, count } from '../lib/format'
import { blurActiveInput, useKeys } from '../lib/keys'
import { useDownloads } from '../stores/downloads'
import { useLibrary } from '../stores/library'
import { useSources } from '../stores/sources'
import { useStatus } from '../stores/status'
import { useTheme } from '../stores/theme'

const route = useRoute(), router = useRouter(), phone = usePhone(), now = useMinute()
const downloads = useDownloads(), sources = useSources(), status = useStatus(), library = useLibrary(), theme = useTheme()
onMounted(() => void status.check({ musicbrainz: true }))

const signingIn = computed(() => !!downloads.enabled && route.query.signin === '1')
const openSignIn = () => void router.push({ query: { signin: '1' } }), closeSignIn = () => void router.replace({ query: {} })
useKeys([
  { key: 'Escape', inInput: true, run: () => {
    if (blurActiveInput()) return true
    if (signingIn.value) { closeSignIn(); return true }
    return false
  } },
  { key: 'r', run: () => { void status.check({ musicbrainz: true }); return true } },
])
const stateWords: Record<WrapperState, string> = { starting: 'WRAPPER STARTING', running: 'WRAPPER RUNNING', signed_out: 'WRAPPER SIGNED OUT', signing_in: 'WRAPPER SIGNING IN', awaiting_code: 'WAITING FOR THE CODE', error: 'WRAPPER ERROR' }

const apple = computed(() => sources.byId('applemusic')), qobuz = computed(() => sources.byId('qobuz'))
const others = computed(() => sources.list.filter((s) => s.id !== 'applemusic' && s.id !== 'qobuz'))
const canSignIn = computed(() => !!apple.value?.enabled && status.wrapper?.state !== 'running')
const appleLines = computed(() => {
  if (!apple.value?.enabled) return [tr('NOT SET UP')]
  const w = status.wrapper
  return !w ? [status.wrapperAnswers ? tr('READING THE WRAPPER') : tr('WRAPPER DOESN\'T ANSWER')] : [tr(stateWords[w.state]), ...(w.storefront ? [tr('STOREFRONT {0}', w.storefront.toUpperCase())] : [])]
})
const qobuzDetail = computed(() => (qobuz.value?.health.detail ?? {}) as { label?: string; proxy?: boolean })
const qobuzNote = computed(() => qobuzDetail.value.label ? tr('{0} subscription · proxy {1}', qobuzDetail.value.label, qobuzDetail.value.proxy ? tr('on') : tr('off')) : (qobuz.value?.enabled ? '' : tr('No token')))
const qobuzLines = computed(() => !qobuz.value?.enabled ? [tr('NOT SET UP')] : [qobuz.value.health.ok ? tr('TOKEN WORKS') : (qobuz.value.health.message || tr('TOKEN FAILED')).toUpperCase()])
const navidromeLines = computed(() => {
  const s = status.scan; if (!s) return []; if (!s.enabled) return [tr('NOT SET UP')]; if (!s.ok) return [(s.message || tr('DOESN\'T ANSWER')).toUpperCase()]
  return [tr('ONLINE · {0} MS', s.latency_ms), s.scanning ? tr('SCANNING · {0}', s.count) : s.last_scan ? tr('LAST SCAN {0}', ago(s.last_scan, now.value).toUpperCase()) : tr('NO SCAN YET')]
})
const navidromeLamp = computed(() => (!status.scan?.enabled ? 'off' : status.scan.ok ? 'ok' : 'bad'))
const telegramLines = computed(() => !status.telegram ? [] : !status.telegram.enabled ? [tr('NOT SET UP')] : [status.telegram.connected ? tr('CONNECTED') : tr('NOT CONNECTED'), tr('ANSWERS {0}', count(status.telegram.users, 'user')).toUpperCase()])
const telegramLamp = computed(() => (!status.telegram?.enabled ? 'off' : status.telegram.connected ? 'ok' : 'bad'))
const mbDown = computed(() => status.musicbrainz?.ok === false)
const libraryLamp = computed(() => (library.index?.error ? 'bad' : library.index?.indexing ? 'run' : mbDown.value ? 'warn' : 'ok'))
const libraryLines = computed(() => {
  const i = library.index; if (!i) return []; if (i.error) return [i.error.toUpperCase()]
  const mb = status.musicbrainz
  return [i.indexing ? tr('INDEXING · {0} FILES READ', i.read) : tr('INDEXED'), `${count(i.albums, 'album')} · ${count(i.tracks, 'track')}`.toUpperCase(), ...(mb ? [mb.ok ? tr('MUSICBRAINZ ANSWERS · {0} MS', mb.latency_ms) : mb.message.toUpperCase()] : [])]
})
const otherLines = (s: Source) => [s.enabled ? (s.health.ok ? tr('WORKS') : (s.health.message ?? tr('FAILED')).toUpperCase()) : tr('NOT SET UP')]
</script>

<template>
  <SignIn v-if="signingIn && phone" @close="closeSignIn" />
  <div v-else :class="phone ? 'stack' : 'status-scroll col g16'">
    <NoticeSlot v-if="!phone && downloads.enabled" class="desk-col" />
    <component :is="phone ? 'section' : 'div'" :class="phone ? 'win' : 'col g16 desk-col'" :aria-label="phone ? tr('Status') : undefined">
      <div v-if="phone" class="tb"><h1>{{ tr('Status') }}</h1><span class="stripes"></span><LocaleSwitch /><button type="button" class="wbtn" :aria-label="tr('Check again')" :title="tr('Check again')" @click="status.check({ musicbrainz: true })"><Icon name="scan" /></button></div>
      <div :class="phone ? 'vscroll' : 'col g16'">
        <template v-if="downloads.enabled">
          <PartCard v-if="qobuz" name="Qobuz" :lamp="sourceLamp(qobuz)" :note="qobuzNote" :lines="qobuzLines">
            <template v-if="!qobuz.enabled" #text><SetupLink part="qobuz" name="Qobuz" /></template>
            <template v-else-if="!qobuz.health.ok" #text>
              <div :class="phone ? 'col g4' : 'note replace'"><div class="col g4"><strong v-if="!phone" class="px small-h">{{ tr('Replace the token') }}</strong><ol class="steps" :class="{ sub: !phone }"><li>{{ tr('Sign in at play.qobuz.com in a browser.') }}</li><li>{{ tr('Copy the user auth token from the web player\'s local storage.') }}</li><li>{{ tr('Put it in') }} <code class="mono">SHELF_QOBUZ_TOKEN</code> {{ tr('and restart Shelf.') }}</li></ol></div></div>
            </template>
          </PartCard>
          <PartCard v-if="apple" name="Apple Music" :lamp="sourceLamp(apple)" :note="phone ? tr('The wrapper') : tr('The wrapper, for decryption')" :lines="appleLines">
            <template v-if="!apple.enabled" #text><SetupLink part="applemusic" name="Apple Music" /></template>
            <template v-else-if="phone && canSignIn" #text><p class="t2">{{ apple.health.message }}</p></template>
            <template v-if="apple.enabled" #keys><button v-if="canSignIn" type="button" class="key sun" @click="openSignIn"><Icon name="user" />{{ tr('Sign in') }}</button><button type="button" class="key" @click="status.restart().then(status.applyWrapper).catch(() => {})">{{ tr('Restart') }}</button></template>
            <LogView v-if="apple.enabled" wrapper />
          </PartCard>
          <PartCard v-for="s in others" :key="s.id" :name="s.name" :lamp="sourceLamp(s)" :lines="otherLines(s)"><SetupLink v-if="!s.enabled" :part="s.id" :name="s.name" /></PartCard>
        </template>
        <div :class="{ pair: !phone }">
          <PartCard name="Navidrome" :lamp="navidromeLamp" :note="status.scan?.address" :lines="navidromeLines"><SetupLink v-if="status.scan?.enabled === false" part="navidrome" name="Navidrome" /><template v-if="status.scan?.enabled" #keys><button type="button" class="key" :disabled="status.scan.scanning" @click="status.startScan()">{{ tr('Scan now') }}</button></template></PartCard>
          <PartCard v-if="downloads.enabled" name="Telegram" :lamp="telegramLamp" :note="status.telegram?.username ? `@${status.telegram.username}` : ''" :lines="telegramLines"><SetupLink v-if="status.telegram?.enabled === false" part="telegram" name="Telegram" /></PartCard>
          <PartCard v-if="library.index" :name="tr('Library')" :lamp="libraryLamp" :lines="libraryLines"><template v-if="mbDown" #text><p class="t2">{{ tr('Editing and saving still work. Suggestions from MusicBrainz are missing until it answers.') }}</p></template></PartCard>
        </div>
        <AgentsPanel />
        <NoticeChoice v-if="downloads.enabled" />
        <DensityChoice v-if="!phone" />
        <AccountSettings />
        <section v-if="phone" class="smod" :aria-label="tr('Theme')">
          <div class="smod-h"><h2>{{ tr('Theme') }}</h2></div>
          <div class="segk block" role="radiogroup" :aria-label="tr('Theme')"><button type="button" role="radio" :aria-checked="!theme.day" @click="theme.day = false">{{ tr('Night') }}</button><button type="button" role="radio" :aria-checked="theme.day" @click="theme.day = true">{{ tr('Day') }}</button></div>
        </section>
        <BuildInfo :last="phone" />
      </div>
    </component>
    <NoticeSlot v-if="phone && downloads.enabled" />
    <SignIn v-if="!phone && signingIn" @close="closeSignIn" />
  </div>
</template>

<style scoped>
.rs .status-scroll { flex: 1; min-height: 0; margin: 0 14px; padding: 20px calc(var(--gutter) - 14px) 28px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
.rs .desk-col { width: 100%; max-width: 1240px; margin: 0 auto; }
.rs .pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
.rs .pair :deep(.plate) { min-height: 44px; } .rs .steps { display: flex; flex-direction: column; gap: 4px; margin: 0; padding-left: 20px; color: var(--text-2); }
.rs code { color: var(--text); } .rs .replace { flex: 1 1 360px; border-color: var(--red); }
</style>
