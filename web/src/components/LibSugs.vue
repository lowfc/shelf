<script setup lang="ts">
import { noun, tr } from '../lib/i18n'
import { computed, ref } from 'vue'
import type { Suggestion } from '../api/types'
import type { Offers } from '../lib/tags'
import { useEditor } from '../stores/editor'
import LibSug from './LibSug.vue'

const props = defineProps<{ offers: Offers; label: string; block?: boolean }>()
defineEmits<{ use: [s: Suggestion] }>()
const editor = useEditor(), openAt = ref<string | null>(null)
const stamp = computed(() => `${editor.album?.id}:${editor.trackId}:${props.offers.held}`)
const n = computed(() => props.offers.rivals.length)
const key = (s: Suggestion) => `${s.field}${s.source}${s.values?.join()}`
</script>

<template>
  <LibSug v-for="s in offers.shown" :key="key(s)" :s="s" :block="block" @use="$emit('use', s)" />
  <template v-if="n > 0">
    <template v-if="openAt === stamp"><LibSug v-for="s in offers.rivals" :key="key(s)" :s="s" :block="block" @use="$emit('use', s)" /></template>
    <button v-else type="button" class="sug fold" :class="{ block }" :aria-label="tr('Show {0} other {1} for {2}', n, noun(n, 'suggestion'), label)" @click="openAt = stamp"><span class="sug-v">{{ tr('{0} other', n) }}</span></button>
  </template>
</template>
