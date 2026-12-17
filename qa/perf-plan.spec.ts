import { generatePerf, perfPlanPath, planSizes } from '../tools/gen-perf.mjs';
import { expect, measurePlan, test, withIsolatedVault } from './harness';

const trials = 30;

test('O-22: 실제 Obsidian에서 Plan 셀 저장부터 재색인까지 측정한다', async ({}, testInfo) => {
  await withIsolatedVault('perf-vault', testInfo, vault=>generatePerf(vault,{markdownControl:true}), async page => {
    await page.waitForFunction(() => {
      const { vault, metadataCache } = window.app!;
      const files = vault.getMarkdownFiles();
      return files.length === 6003 && metadataCache.initialized && metadataCache.isCacheClean();
    }, undefined, { timeout: 100_000, polling: 200 });

    const results = [];
    for (const rows of planSizes) {
      const result = await measurePlan(page, perfPlanPath(rows), rows, trials);
      expect(result.samples).toHaveLength(trials);
      expect(result.samples.every(sample => Number.isFinite(sample) && sample >= 0)).toBe(true);
      const ordered = [...result.samples].sort((left, right) => left - right);
      results.push({ ...result, median: (ordered[14] + ordered[15]) / 2, p95: ordered[Math.ceil(trials * 0.95) - 1] });
    }
    const decision = results[1].p95 > 100 ? 'TSV 옆 파일로 전환' : 'md 표 유지';
    const summary = results.map(({ rows, median, p95 }) => `${rows}행 중앙값 ${median.toFixed(1)}ms p95 ${p95.toFixed(1)}ms`).join(', ');
    console.log(`O-22 결과: ${summary} → ${decision}`);
    await testInfo.attach('O-22', { body: JSON.stringify({ decision, results }, null, 2), contentType: 'application/json' });
  });
});
