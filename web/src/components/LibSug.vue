<script setup lang="ts">
import { tr } from '../lib/i18n'
import { computed } from 'vue'
import type { Suggestion } from '../api/types'

const props = defineProps<{ s: Suggestion; block?: boolean }>()
defineEmits<{ use: [] }>()
const value = computed(() => (props.s.tracks ? (props.s.proposal ? (props.s.values?.join(', ') || (props.s.values ? tr('Remove tag') : tr('Per track'))) : tr('Every track')) : (props.s.values ?? []).join(', ')))
const confidence = computed(() => props.s.unrated ? tr('Not rated') : `${props.s.confidence}%`)
const from = computed(() => props.s.sources.map((s) => props.s.proposal ? s : tr(s)).join(', '))
</script>

<template>
  <button type="button" class="sug" :class="{ block }" :aria-label="tr('Use {0}, from {1}, {2}', value, from, confidence)" @click="$emit('use')">
    <span class="sug-v">{{ value }}</span><span class="sug-s">{{ from }}</span><span class="sug-p">{{ confidence }}</span>
  </button>
</template>
