<script setup lang="ts">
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
  <a class="key" :href="`https://github.com/tikhonp/shelf/blob/main/docs/${guide(part)}`" target="_blank" rel="noreferrer">Set up {{ name }}</a>
</template>
