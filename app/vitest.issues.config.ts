import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: { include: ['tests/issues/**/*.test.tsx'], environment: 'jsdom', testTimeout: 40_000 },
});
