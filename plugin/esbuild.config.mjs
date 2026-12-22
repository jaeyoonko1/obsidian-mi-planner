import { spawnSync } from 'node:child_process';
import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, context } from 'esbuild';

const root = fileURLToPath(new URL('.', import.meta.url));
const watch = process.argv.includes('--watch');
const bench = process.argv.includes('--bench');

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths = await Promise.all(entries.map(entry => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : path;
  }));
  return paths.flat().sort();
}

async function stylesheetFiles() {
  const directory = resolve(root, 'styles');
  const paths = (await readdir(directory)).filter(file => file.endsWith('.css')).sort().map(file => resolve(directory, file));
  const tokens = resolve(directory, 'tokens.css');
  const interaction = resolve(directory, 'interaction.css');
  return [tokens, ...paths.filter(path => path !== tokens && path !== interaction),
    resolve(root, 'src/util/host.css'), interaction];
}

if (process.argv.includes('--test')) {
  const entryPoints = (await readdir(resolve(root, 'test')))
    .filter(file => file.endsWith('.test.ts'))
    .map(file => `test/${file}`);
  if (!entryPoints.length) throw new Error('No unit test files found.');
  const outdir = './dist/test';
  const { metafile } = await build({
    absWorkingDir: root, entryPoints, outdir, bundle: true, metafile: true,
    platform: 'node', format: 'cjs', target: 'node20', outExtension: { '.js': '.cjs' },
  });
  const paths = Object.keys(metafile.outputs).filter(path => path.endsWith('.test.cjs'));
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...paths], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} else {
  const outdir = resolve(root, watch ? '../sample-vault/.obsidian/plugins/mi-planner' : 'dist');
  const options = {
    absWorkingDir: root,
    entryPoints: ['src/main.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'es2020',
    external: ['obsidian', 'electron', '@codemirror/view'],
    // The ported PPTX Studio license must travel with every copy of main.js.
    banner: { js: '/*\n' + await readFile(resolve(root, '../NOTICE.md'), 'utf8').then(text => text.match(/MIT License[\s\S]*?SOFTWARE\./)[0]) + '\n*/' },
    ...(!watch && { minify: true, legalComments: 'none', keepNames: true }),
    outdir,
    plugins: [{
      name: 'plugin-package',
      setup(builder) {
        builder.onResolve({ filter: /^mi:sample$/ }, () => ({ path: 'mi:sample', namespace: 'mi-fixtures' }));
        builder.onLoad({ filter: /.*/, namespace: 'mi-fixtures' }, async () => {
          const vault = resolve(root, '../sample-vault');
          const files = await listFiles(resolve(vault, 'MI'));
          const imagePath = resolve(vault, 'MI/첨부/w03-edge-compare.png');
          const entries = await Promise.all(files.filter(path => path !== imagePath).map(async path => [
            relative(vault, path).split(sep).join('/'), await readFile(path, 'utf8'),
          ]));
          const image = (await readFile(imagePath)).toString('base64');
          return {
            contents: `export default ${JSON.stringify({ files: Object.fromEntries(entries), image })};`,
            watchFiles: [...files, ...await stylesheetFiles(), resolve(root, 'manifest.json')],
            watchDirs: [resolve(root, 'styles')],
          };
        });
        builder.onEnd(async result => {
          if (result.errors.length) return;
          const sources = await Promise.all((await stylesheetFiles()).map(path => readFile(path, 'utf8')));
          await Promise.all([
            copyFile(resolve(root, 'manifest.json'), resolve(outdir, 'manifest.json')),
            writeFile(resolve(outdir, 'styles.css'), sources.join('\n'), 'utf8'),
          ]);
        });
      },
    }],
  };
  if (watch) await (await context(options)).watch();
  else await build(options);

  if (bench) {
    const outfile = 'dist/test/startup.bench.cjs';
    await build({
      absWorkingDir: root, entryPoints: ['test/bench/startup.bench.ts'], outfile,
      bundle: true, platform: 'node', format: 'cjs', target: 'node20',
    });
    const result = spawnSync(process.execPath, [outfile], { cwd: root, stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
}
