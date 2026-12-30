<script setup lang="ts">
import { tr } from '../lib/i18n'
import { computed, ref } from 'vue'
import type { Format } from '../api/types'
import { defaultFormat } from '../lib/formats'
import FormatKnob from './FormatKnob.vue'
import Modal from './Modal.vue'

const props = defineProps<{ title: string; formats: Format[]; initial?: string }>()
const emit = defineEmits<{ close: []; confirm: [Format | undefined] }>()
const picked = ref(props.initial ?? '')
const format = computed(() => props.formats.find(f => f.id === picked.value) ?? defaultFormat(props.formats))
</script>

<template>
  <Teleport to=".rs">
    <Modal :title="tr('Download again?')" @close="emit('close')">
      <div class="col pad g12">
        <p class="bold wrap-title">{{ title }}</p>
        <p>{{ tr('This item is in your library. Choose a format or keep the current selection. The source may skip complete files.') }}</p>
        <div v-if="format" class="panel line wrap g12">
          <FormatKnob :model-value="format.id" :formats="formats" @update:model-value="picked = $event" />
          <p class="t2 sm">{{ format.description }}</p>
        </div>
        <div class="line wrap g12">
          <button type="button" class="key" @click="emit('close')">{{ tr('Cancel') }}</button>
          <button type="button" class="key sun" @click="emit('confirm', format)">{{ tr('Download again') }}</button>
        </div>
      </div>
    </Modal>
  </Teleport>
</template>

<style scoped>
.wrap-title { overflow-wrap: anywhere; }
</style>
