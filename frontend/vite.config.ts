import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: Object.fromEntries(['/api','/auth','/verify-email','/reset-password'].map(prefix => [prefix, { target: 'http://127.0.0.1:5000',ws:true }])) },
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'], include: ['src/**/*.test.{ts,tsx}'], restoreMocks: true },
});
