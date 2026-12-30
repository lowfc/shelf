<script setup lang="ts">
import { tr } from '../lib/i18n'
defineProps<{ part: string; name: string }>()

function guide(part: string) {
  switch (part) {
    case 'qobuz': return 'sources/qobuz.md#settings'
    case 'navidrome': return 'deployment.md#docker-compose'
    default: return 'deployment.md#optional-downloads'
  }
}
</script>

<template>
  <a class="key" :href="`https://github.com/tikhonp/shelf/blob/main/docs/${guide(part)}`" target="_blank" rel="noreferrer">{{ tr('Set up {0}', name) }}</a>
</template>
