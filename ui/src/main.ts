import { createApp } from 'vue'
import App from './App.vue'
import '@synra/theme/ui.css'
import './style.css'

createApp(App).mount('#app')
window.synra?.ready()
