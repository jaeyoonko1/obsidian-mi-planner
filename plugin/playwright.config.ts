import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '../qa',
  respectGitIgnore: true,
  outputDir: '../qa/.tmp/test-results',
  workers: 1,
  retries: 0,
  timeout: 180_000,
  reporter: 'list',
});
