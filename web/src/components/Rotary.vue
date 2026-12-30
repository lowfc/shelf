<script setup lang="ts" generic="T extends string">
import { computed, ref } from 'vue'
const props = defineProps<{
  options: { id: T; label: string }[]
  modelValue: T
  label: string
}>()
const emit = defineEmits<{ 'update:modelValue': [T] }>()
const root = ref<HTMLElement>()

const at = computed(() => props.options.findIndex((o) => o.id === props.modelValue))
const activeIdx = computed(() => Math.max(0, at.value))

function onKey(e: KeyboardEvent, i: number) {
  if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
  const n = props.options.length
  const next = { ArrowRight: (i + 1) % n, ArrowDown: (i + 1) % n, ArrowLeft: (i + n - 1) % n, ArrowUp: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key]
  if (next === undefined) return
  e.preventDefault()
  e.stopPropagation()
  const target = props.options[next]!
  emit('update:modelValue', target.id)
  root.value?.querySelector<HTMLElement>(`[role="radio"][data-opt="${target.id}"]`)?.focus()
}
</script>

<template>
  <div ref="root" class="rotary" role="radiogroup" :aria-label="label">
    <span class="rot-title" aria-hidden="true">{{ label }}</span>
    <div class="rot-labels">
      <button v-for="(o, i) in options" :key="o.id" type="button" role="radio" :data-opt="o.id" :aria-checked="o.id === modelValue" :tabindex="i === activeIdx ? 0 : -1" @click="emit('update:modelValue', o.id)" @keydown="onKey($event, i)">{{ o.label }}</button>
    </div>
  </div>
</template>
