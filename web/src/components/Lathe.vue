<script setup lang="ts">
import { computed } from 'vue'
import { vVars } from '../lib/async'
import Cover from './Cover.vue'

const props = defineProps<{ size: number; progress: number; cover: string; spin: boolean }>()
const vars = computed(() => ({ '--s': `${props.size}px`, '--p': String(props.progress) }))
</script>

<template>
  <div v-vars="vars" class="lathe" :class="{ spin }" aria-hidden="true">
    <Cover class="label" :url="cover" :size="size" />
  </div>
</template>

<style scoped>
.rs .lathe { display: grid; flex: none; width: var(--s); height: var(--s); padding: 4px; background: conic-gradient(var(--sun) calc(var(--p) * 100%), var(--edge) 0); border-radius: 50%; }
.rs .lathe .label { width: 100%; height: 100%; border: 4px solid var(--win); border-radius: 50%; }
@media (prefers-reduced-motion: no-preference) { .rs .lathe.spin .label { animation: rs-spin 12s linear infinite; } }
</style>
