import { defineConfig } from 'vitest/config'
import path from 'path'

// Runs src/**/*.emulator.ts against the Firebase emulators (see `npm run test:emulator`).
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: {
    environment: 'node',
    include: ['src/**/*.emulator.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
  },
})
