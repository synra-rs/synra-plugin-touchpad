import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: { dedupe: ['vue'] },
  build: { sourcemap: false },
  test: { environment: 'jsdom', clearMocks: true, restoreMocks: true },
})
