import { createPinia } from 'pinia'
import { createApp } from 'vue'
import { createWebHistory } from 'vue-router'
import App from './App.vue'
import { initLocale } from './lib/i18n'
import { createAppRouter } from './router'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/parts.css'

await initLocale()
createApp(App).use(createPinia()).use(createAppRouter(createWebHistory())).mount('#app')
