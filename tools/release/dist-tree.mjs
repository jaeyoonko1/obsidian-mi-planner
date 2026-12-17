import { lstat, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = join(root, 'plugin/dist');
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--out' || !args[1].trim()) {
  throw new Error('Usage: node tools/release/dist-tree.mjs --out <dir>');
}

const source = JSON.parse(await readFile(join(root, 'plugin/manifest.json'), 'utf8'));
const manifest = await readFile(join(dist, 'manifest.json'));
const { id, version } = JSON.parse(manifest);
if (id !== 'mi-planner' || id !== source.id || version !== source.version ||
    !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) {
  throw new Error('plugin/dist의 manifest가 원본과 다릅니다. plugin에서 npm run build를 실행하세요.');
}

// Read every input before replacing anything in the dist worktree.
const files = new Map([['manifest.json', manifest]]);
for (const name of ['main.js', 'styles.css']) files.set(name, await readFile(join(dist, name)));
const themes = await readdir(join(root, 'theme')).catch(error => {
  if (error.code === 'ENOENT') return [];
  throw error;
});
for (const name of ['MI Aurora', 'MI Graphite']) {
  if (!themes.includes(name)) continue;
  for (const file of ['manifest.json', 'theme.css']) {
    files.set(`themes/${name}/${file}`, await readFile(join(root, 'theme', name, file)));
  }
}
// A case-insensitive checkout can retain the old launcher spelling.
const tools = join(root, 'tools/release');
const updater = (await readdir(tools)).find(name => name.toLowerCase() === 'update.cmd');
if (!updater) throw new Error('Missing tools/release/update.cmd');
files.set('update.cmd', (await readFile(join(tools, updater), 'utf8')).replace(/\r?\n/g, '\r\n'));
files.set('README.md', `# MI-Planner ${version}

이 브랜치는 자동 생성됩니다. 소스는 [main](https://github.com/jaeyoonko1/obsidian-mi-planner/tree/main) 브랜치에 있습니다.
This branch is generated automatically. See the main branch for source code.

볼트 폴더에서 설치한 뒤 Obsidian에서 MI-Planner를 켜세요.
Install from your vault folder, then enable MI-Planner in Obsidian.

    git clone -b dist https://github.com/jaeyoonko1/obsidian-mi-planner .obsidian/plugins/mi-planner

볼트 폴더에서 업데이트하거나 플러그인 폴더의 update.cmd를 실행한 뒤 플러그인을 다시 불러오세요.
Update from the vault folder or run update.cmd in the plugin folder, then reload the plugin.

    git -C .obsidian/plugins/mi-planner fetch --no-tags origin +refs/heads/dist:refs/remotes/origin/dist && git -C .obsidian/plugins/mi-planner merge --ff-only origin/dist
`);
for (const [name, data] of files) {
  if (!data.length) throw new Error(`Empty release file: ${name}`);
}

const out = resolve(args[1]);
// Never traverse a junction or remove source files, a Git directory or a drive root.
for (let path = out; dirname(path) !== path; path = dirname(path)) {
  const stat = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error(`Unsafe output path: ${path}`);
}
const inside = (parent, path) => {
  const rel = relative(parent, path);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
};
const protectedDirs = ['plugin', 'theme', 'tools', 'docs', 'design', 'sample-vault'];
const qaTemp = join(root, 'qa/.tmp');
if (dirname(out) === out || inside(out, await realpath(root)) || [homedir(), tmpdir()].some(dir => inside(out, dir)) ||
    out.split(sep).some(part => part.toLowerCase() === '.git') ||
    (inside(join(root, 'qa'), out) && (!inside(qaTemp, out) || !relative(qaTemp, out))) ||
    protectedDirs.some(dir => inside(join(root, dir), out))) {
  throw new Error(`Unsafe output path: ${out}`);
}
await mkdir(out, { recursive: true });
for (const name of await readdir(out)) {
  if (name.toLowerCase() !== '.git') await rm(join(out, name), { recursive: true });
}
for (const [name, data] of files) {
  const path = join(out, name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}
console.log(`MI-Planner ${version} · ${files.size} files · ${out}`);
