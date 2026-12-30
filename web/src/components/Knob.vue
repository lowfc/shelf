<script setup lang="ts">
import { tr } from '../lib/i18n'
import { computed } from 'vue'
import { vVars } from '../lib/async'

const props = defineProps<{ color: 'red' | 'blue' | 'grey'; size: number; angle: number; label: string }>()
defineEmits<{ press: [] }>()
const vars = computed(() => ({ '--s': `${props.size}px`, '--a': `${props.angle}deg` }))
</script>

<template>
  <button v-vars="vars" type="button" class="knob" :class="color" :aria-label="label" :title="tr('Press to turn')" @click="$emit('press')"><i></i></button>
</template>

<style scoped>
.rs .knob { position: relative; flex: none; width: var(--s); height: var(--s); padding: 0; border: 2px solid var(--edge); border-radius: 50%; background: var(--field); cursor: pointer; }
.rs .knob:hover { border-color: var(--sun-text); }
.rs .knob > i { position: absolute; inset: 12%; transform: rotate(var(--a)); transition: transform .18s; }
.rs .knob > i::after { content: ""; position: absolute; top: 0; left: calc(50% - 1.5px); height: 45%; width: 3px; border-radius: 2px; background: var(--sun); }
@media (prefers-reduced-motion: reduce) { .rs .knob > i { transition: none; } }
</style>
