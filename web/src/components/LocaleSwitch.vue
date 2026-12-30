<script setup lang="ts">
import { locale, localeError, setLocale, tr } from '../lib/i18n'

const languages = { en: 'English', ru: 'Русский' } as const
</script>

<template>
  <div class="locale-switch" role="group" :aria-label="tr('Language')">
    <button v-for="(label, code) in languages" :key="code" type="button" :lang="code" :aria-pressed="locale === code"
      :aria-label="label" :title="label" @click="setLocale(code)">{{ code.toUpperCase() }}</button>
    <span v-if="localeError" class="locale-error" role="alert">{{ localeError }}</span>
  </div>
</template>

<style scoped>
.rs .locale-error { position: fixed; right: 12px; top: 60px; z-index: 51; padding: 12px; width: min(320px, 94vw); border-radius: 10px; background: var(--win-2); color: var(--text); box-shadow: var(--floating); }
.rs .locale-switch { display: inline-flex; align-items: center; flex: none; padding: 2px; border: 1px solid var(--line); background: var(--win-2); border-radius: 9px; gap: 2px; }
.rs .locale-switch button { border: 0; background: transparent; padding: 0 7px; height: 25px; border-radius: 6px; font: inherit; font-size: 12px; line-height: 1; letter-spacing: .02em; font-weight: 650; color: var(--text-2); cursor: pointer; }
.rs .locale-switch button:hover { color: var(--text); background: var(--line); }
.rs .locale-switch button[aria-pressed=true] { color: var(--sun-text); background: var(--accent-soft); }
@media (max-width: 719px) {
  .rs .locale-switch button { height: 32px; min-width: 35px; }
  .rs .tb .locale-switch button[aria-pressed=true] { display: none; }
  .rs .tb .locale-switch { padding: 0; }
}
</style>
