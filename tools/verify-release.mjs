import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { maxArchiveBytes, readZip } from './release/archive.mjs';
import { sha256, verifyContents } from './release/package.mjs';

try {
  const [argument, ...rest] = process.argv.slice(2);
  if (!argument || rest.length) throw new Error('Usage: node tools/verify-release.mjs <zip | --self-test>');
  if (argument === '--self-test') {
    await import('./release/self-test.mjs');
  } else {
    const name = basename(argument);
    const match = /^MI-Planner-(\d+\.\d+\.\d+(?:-beta)?)\.zip$/.exec(name);
    if (!match) throw new Error('Expected MI-Planner-X.Y.Z.zip');
    if ((await stat(argument)).size > maxArchiveBytes) throw new Error('ZIP exceeds size limit');
    const zip = await readFile(argument);
    const digest = sha256(zip);
    const checksum = await readFile(`${argument}.sha256`, 'utf8');
    if (checksum !== `${digest}  ${name}\n`) throw new Error('ZIP and SHA-256 sidecar disagree');
    await verifyContents(readZip(zip), match[1]);
    console.log(`Verified ${name} (SHA-256 ${digest})`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
