import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assemble, sha256 } from './release/package.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
try {
  const { values } = parseArgs({ options: { 'with-sample': { type: 'boolean' }, out: { type: 'string' } } });
  const out = values.out ? resolve(values.out) : join(root, 'release');
  const { version, zip } = await assemble(root, values['with-sample']);
  const name = `MI-Planner-${version}.zip`;
  const digest = sha256(zip);
  const checksum = `${digest}  ${name}\n`;
  await mkdir(out, { recursive: true });
  const stage = await mkdtemp(join(out, '.pilot-build-'));
  try {
    await writeFile(join(stage, name), zip);
    await writeFile(join(stage, `${name}.sha256`), checksum);
    for (const [file, expected] of [[name, zip], [`${name}.sha256`, Buffer.from(checksum)]]) {
      try {
        await copyFile(join(stage, file), join(out, file), constants.COPYFILE_EXCL);
      } catch (error) {
        if (error.code !== 'EEXIST' || !(await readFile(join(out, file))).equals(expected)) throw error;
      }
    }
  } finally {
    await rm(join(stage, name), { force: true });
    await rm(join(stage, `${name}.sha256`), { force: true });
    await rmdir(stage);
  }
  console.log(`${join(out, name)}\nSHA-256 ${digest}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
