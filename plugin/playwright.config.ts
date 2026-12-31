import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '../qa',
  respectGitIgnore: true,
  outputDir: '../qa/.tmp/test-results',
  workers: 1,
  retries: 0,
  timeout: 180_000,
  // A PC busy with other work starts the app slowly. Only the wait changes, not what is checked.
  expect: { timeout: Number(process.env.MI_EXPECT_TIMEOUT) || 5_000 },
  reporter: 'list',
});
