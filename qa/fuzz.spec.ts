import { desktop } from './auroraHarness';
import { expect, test } from './harness';
import { known } from './fuzz/known';
import { runFuzz } from './fuzz/run';

test('WP84 · safe editing, fixed regressions then three random traces', async ({},info)=>{
  test.setTimeout(600000);
  await desktop(info,async (page,vault)=>{
    // Keep every trace and screenshot here. Run the up-to-12 minimization replays in the lab.
    const options={page,context:page.context(),vault,log:console.log,output:info.outputPath('fuzz'),defer:true};
    for (const [i,trace] of known.entries()) {
      const result=await runFuzz({...options,trace,seed:90000+i,steps:trace.length});
      expect.soft(result.failures).toEqual([]);
    }
    for (const seed of [8401,8402,8403]) {
      const result=await runFuzz({...options,seed,steps:150});
      expect.soft(result.failures).toEqual([]);
    }
  });
});
