import { defineConfig } from '@playwright/test';

// Starts the built API (in-memory MongoDB) and the built frontend, then drives a real browser.
// Prerequisites: `npm run build` in backend/ and frontend/ (frontend built with the default API URL http://localhost:4000). Set CHROMIUM_PATH to use a local Chrome/Chromium.
export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: 'http://localhost:3100',
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: [
    {
      command: 'node dist/main.js',
      cwd: '../backend',
      env: { PORT: '4000', FRONTEND_ORIGIN: 'http://localhost:3100' },
      url: 'http://localhost:4000/health',
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: 'npx next start -p 3100',
      cwd: '../frontend',
      url: 'http://localhost:3100',
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
