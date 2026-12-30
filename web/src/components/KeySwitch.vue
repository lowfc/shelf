<script setup lang="ts">
// The adjacent passkey switch provides the keyboard and accessible control.
withDefaults(defineProps<{ on?: boolean; half?: boolean; width?: number; press?: boolean }>(), { on: false, half: false, width: 150, press: false })
const emit = defineEmits<{ press: [] }>()
</script>

<template>
  <svg class="keysw" :data-press="press || undefined" :width="width" :height="width" viewBox="0 0 64 64" aria-hidden="true" @click="press && emit('press')">
    <g class="keysw-bow" :class="{ on, half }">
      <circle cx="32" cy="32" r="30" fill="currentColor" opacity=".1" />
      <g fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
        <path :d="on ? 'M23 27v-5a9 9 0 0 1 18 0' : 'M23 27v-5a9 9 0 0 1 18 0v5'" />
        <rect x="17" y="27" width="30" height="22" rx="5" />
        <path d="M32 36v5" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.keysw { flex: none; }
.keysw-bow { color: var(--text-2); }
.keysw-bow.on { color: var(--cyan); }
.keysw-bow.half { color: var(--sun-text); }
</style>
