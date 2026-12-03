import { defineConfig } from '@playwright/test';

// One server: the built API also serves the static frontend export.
// Prerequisite (from the repo root): `npm run build`. Set CHROMIUM_PATH to use a local Chrome/Chromium.
export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: 'http://localhost:4000',
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: {
    command: 'node backend/dist/main.js',
    cwd: '..',
    env: { PORT: '4000' }, // no MONGODB_URI: the API uses its in-memory database
    url: 'http://localhost:4000/api/health',
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
