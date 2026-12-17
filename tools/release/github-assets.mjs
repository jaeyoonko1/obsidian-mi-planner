import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeZip } from './archive.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = join(root, 'plugin/dist');
const theme = join(root, 'theme/MI Aurora');
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--out' || !args[1])) {
  throw new Error('Usage: node tools/release/github-assets.mjs [--out dir]');
}

const manifest = JSON.parse(await readFile(join(root, 'plugin/manifest.json'), 'utf8'));
const built = await readFile(join(dist, 'manifest.json'));
const { id, version } = JSON.parse(built);
if (id !== 'mi-planner' || id !== manifest.id || version !== manifest.version ||
    !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) {
  throw new Error('plugin/dist의 manifest가 원본과 다릅니다. plugin에서 npm run build를 실행하세요.');
}

const out = args.length ? resolve(args[1]) : join(root, 'release/github', version);
// PowerShell 5.1 uses Latin-1 for charset-less irm responses and the system code
// page for BOM-less files. ConvertFrom-StringData decodes these escapes in both.
const script = (await readFile(join(root, 'install.ps1'), 'utf8')).replace(/^\uFEFF/, '')
  .replace(/[^\x00-\x7f]/g, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
const assets = new Map([
  ['main.js', await readFile(join(dist, 'main.js'))],
  ['manifest.json', built],
  ['styles.css', await readFile(join(dist, 'styles.css'))],
  ['theme.css', await readFile(join(theme, 'theme.css'))],
  ['theme-manifest.json', await readFile(join(theme, 'manifest.json'))],
  ['install.ps1', Buffer.from(script)],
  ['install.cmd', await readFile(join(root, 'install.cmd'))],
]);
const checksums = [];
for (const [name, bytes] of assets) {
  if (!bytes.length) throw new Error(`빈 릴리스 파일입니다. ${name}을 확인하세요.`);
  checksums.push(`${createHash('sha256').update(bytes).digest('hex')}  ${name}\n`);
}

assets.set('checksums.txt', Buffer.from(checksums.join('')));
const folder = `MI-Planner-${version}`;
const contents = new Map();
for (const [name, bytes] of assets) contents.set(`${folder}/${name}`, bytes);
contents.set(`${folder}/설치방법.txt`, Buffer.from([
  '1. ZIP 압축을 모두 푸세요. / Extract the ZIP.',
  '2. 푼 폴더에서 install.cmd를 더블클릭하세요. / Double-click install.cmd in the extracted folder.',
  '3. 볼트 번호를 입력하고 Enter를 누르세요. / Enter the vault number and press Enter.',
  '4. Obsidian에서 커뮤니티 플러그인과 MI-Planner를 켜세요. / Enable community plugins and MI-Planner in Obsidian.',
].join('\r\n') + '\r\n'));
const zip = writeZip(contents);
const digest = createHash('sha256').update(zip).digest('hex');

await mkdir(out, { recursive: true });
for (const [name, bytes] of assets) await writeFile(join(out, name), bytes);
await writeFile(join(out, `${folder}.zip`), zip);
await writeFile(join(out, `${folder}.zip.sha256`), `${digest}  ${folder}.zip\n`);
console.log(`MI-Planner ${version} · ${out}`);
