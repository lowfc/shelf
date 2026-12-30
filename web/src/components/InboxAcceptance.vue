<script setup lang="ts">
import { tr } from '../lib/i18n'
import { RouterLink } from 'vue-router'
import type { Acceptance } from '../api/agents'
import { count } from '../lib/format'
import { outcomeClass, outcomeWord } from '../lib/inbox'

defineProps<{ acceptance: Acceptance; albumId: number; phone?: boolean }>()
</script>

<template>
  <div class="line g8 wrap">
    <span class="pill" :class="outcomeClass(acceptance)">{{ outcomeWord(acceptance) }}</span>
    <span class="t2 sm">
      <template v-if="acceptance.outcome.files">{{ tr('{0} of {1} written.', acceptance.outcome.written ?? 0, count(acceptance.outcome.files, 'file')) + ' ' }} </template>
      <template v-if="acceptance.outcome.error">{{ acceptance.outcome.error }} </template>
      <span v-if="acceptance.outcome.expired">{{ tr('Change {0} left the history.', acceptance.change_id) }}</span>
      <RouterLink v-else-if="phone && albumId" :to="{ path: `/library/${albumId}`, query: { view: 'history', change: String(acceptance.change_id) } }">{{ tr('Change {0} in History', acceptance.change_id) }}</RouterLink>
      <span v-else-if="phone">{{ tr('Change {0} is in History on a desktop.', acceptance.change_id) }}</span>
      <RouterLink v-else :to="{ path: '/library', query: { history: '1', change: String(acceptance.change_id) } }">{{ tr('Change {0} in History', acceptance.change_id) }}</RouterLink>
    </span>
  </div>
</template>
