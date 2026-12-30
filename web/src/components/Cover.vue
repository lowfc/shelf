<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { coverUrl } from '../lib/covers'
import { vVars } from '../lib/async'

const props = defineProps<{ url?: string; size: number; round?: boolean; big?: boolean }>()
const failed = ref(false)
const src = computed(() => coverUrl(props.url, props.size))
watch(src, () => (failed.value = false))
</script>

<template>
  <span v-vars="{ '--cv': `${size}px` }" class="cv cover" :class="{ round, big }">
    <img v-if="src && !failed" :src="src" alt="" loading="lazy" decoding="async" @error="failed = true" />
    <Icon v-else name="disc" />
  </span>
</template>

<style scoped>
.rs .cover { display: block; width: var(--cv); height: var(--cv); overflow: hidden; }
.rs .cover:has(> svg) { display: grid; place-items: center; }
.rs .cover > svg.i { width: 42%; height: auto; stroke-width: 1.4; color: var(--text-3); }
.rs .cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
.rs .cover.big { border-radius: 12px; }
</style>
