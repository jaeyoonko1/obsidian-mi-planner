import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPath, maxArchiveBytes, writeZip } from './archive.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const pluginDir = 'MI-Vault/.obsidian/plugins/mi-planner';
const themeDir = 'MI-Vault/.obsidian/themes/MI Graphite';
const previous = new Map([['0.4.0', '0.3.0'], ['0.4.1', '0.4.0'], ['0.4.2', '0.4.1'], ['0.4.3', '0.4.2'], ['0.4.4', '0.4.3'], ['0.4.5', '0.4.4'], ['0.5.0', '0.4.5'], ['0.5.1', '0.5.0'], ['0.5.2', '0.5.1'], ['0.5.3', '0.5.2'], ['0.5.4', '0.5.3'], ['0.5.5', '0.5.4'], ['0.6.0', '0.5.5'], ['0.6.1', '0.6.0'], ['0.6.3', '0.6.1'], ['0.6.4', '0.6.3'], ['0.6.5', '0.6.4'], ['0.6.6', '0.6.5'], ['0.6.7', '0.6.6'], ['0.6.8', '0.6.7'], ['0.6.9', '0.6.8'], ['0.6.10', '0.6.9'], ['0.7.0', '0.6.10'], ['0.7.1', '0.7.0'], ['0.7.2', '0.7.1'], ['0.7.3', '0.7.2'], ['0.7.4', '0.7.3'], ['0.7.5', '0.7.4'], ['0.7.6', '0.7.5'], ['0.7.7', '0.7.6'], ['0.7.8', '0.7.7'], ['0.8.0', '0.7.8'], ['0.8.1', '0.8.0'], ['0.8.2', '0.8.1'], ['0.8.3', '0.8.2'], ['0.8.4', '0.8.3'], ['0.8.5', '0.8.4'], ['0.8.6', '0.8.5'], ['0.8.7', '0.8.6'], ['0.8.8', '0.8.7'], ['0.8.9', '0.8.8'], ['0.8.10', '0.8.9']]);
const aurora = version => version === '0.3.0' || previous.has(version);
const auroraDir = 'MI-Vault/.obsidian/themes/MI Aurora';
const hero = ['note-light.png','note-dark.png','today-light.png','today-dark.png'];
const themeNames = ['manifest.json', 'theme.css'];
const pluginFiles = ['main.js', 'manifest.json', 'styles.css'];
const scripts = ['Start.cmd', 'Start-Isolated.cmd', 'Update.cmd', 'Pilot.Common.ps1', 'Start-Pilot.ps1', 'Update-Pilot.ps1'];
const migrationFiles = ['tools/migrate/mi_planner_to_obsidian.py','tools/migrate/README.md'];
const includesMigration = version => !['0.1.0','0.1.1'].includes(version);
async function migrationBytes(name) {
  const text = await readFile(join(here,'../..',name),'utf8');
  return Buffer.from(text.replace(/C:\\+CODEX\\+MI_Planner/g,'원본폴더').replace(/C:\\+(?:내 볼트|경로\\+MI-Vault)/g,'MI-Vault'));
}
function pane(prefix, types, width) {
  const id = (index) => prefix + String(index).padStart(15, '0');
  return {
    id: id(0), type: 'split', direction: width ? 'horizontal' : 'vertical',
    ...(width && { width, collapsed: false }),
    children: [{
      id: id(1), type: 'tabs', currentTab: 0,
      children: types.map((type, index) => ({ id: id(index + 2), type: 'leaf', state: { type, state: {} } })),
    }],
  };
}
const main = pane('1', ['mi-today']);
const config = new Map([
  ['app.json', { attachmentFolderPath: 'MI/첨부', checkForUpdates: false }],
  ['appearance.json', { cssTheme: 'MI Graphite', theme: 'obsidian' }],
  ['workspace.json', {
    main, active: main.children[0].children[0].id,
    left: pane('2', ['mi-nav', 'file-explorer', 'search', 'bookmarks'], 264),
    right: pane('3', ['mi-inspector', 'backlink', 'outline', 'outgoing-link', 'tag', 'all-properties'], 336),
    lastOpenFiles: [],
  }],
  ['community-plugins.json', ['mi-planner']],
  ['hotkeys.json', {}],
]);
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-beta)?$/;
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const utf8 = new TextDecoder('utf-8', { fatal: true });
const bom = Buffer.from('efbbbf', 'hex');

function configuration(version) {
  const settings = new Map(config);
  if (aurora(version)) settings.set('appearance.json', {cssTheme:'MI Aurora', theme:'obsidian'});
  return settings;
}

async function scriptBytes(name, version) {
  const source = await bytes(join(here, name === 'Update.cmd' ? 'Update-Pilot.cmd' : name));
  let script = utf8.decode(source);
  if (aurora(version) && name === 'Update-Pilot.ps1') {
    const install = 'Install-PilotStage $installed.Path $stage $backup';
    if (!script.includes(install)) throw new Error('Missing updater stage');
    script = utf8.decode(await bytes(join(here,'Install-Aurora.ps1'))) + '\n' + script.replace(install,'Install-AuroraStage');
  }
  const normalized = Buffer.from(script.replace(/\r?\n/g, '\r\n') + '\r\n');
  return name.endsWith('.ps1') ? Buffer.concat([bom, normalized]) : normalized;
}

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const json = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const parse = (data) => JSON.parse(utf8.decode(data));

async function plainPath(path, directory) {
  const parent = dirname(path);
  if (parent !== path) await plainPath(parent, true);
  const stat = await lstat(path);
  if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile())) {
    throw new Error(`Expected regular ${directory ? 'directory' : 'file'}: ${path}`);
  }
  return stat;
}

async function bytes(path, allowEmpty = false) {
  const { size } = await plainPath(path, false);
  if ((!allowEmpty && !size) || size > maxArchiveBytes) throw new Error(`Invalid input size: ${path}`);
  return readFile(path);
}

const html = (content) => content.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function readme(version, screens, sample) {
  const images = screens.filter(path => !aurora(version) || !hero.includes(basename(path))).map((path) => `<figure><img src="screens/${encodeURIComponent(basename(path))}" alt="${html(basename(path, '.png'))} 실행 화면"></figure>`);
  return Buffer.from(`<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>MI-Planner ${version}</title><h1>MI-Planner ${version}</h1>${aurora(version) ? `<style>body{max-width:1120px;margin:auto;padding:24px;font:16px/1.65 "Segoe UI",sans-serif}img{max-width:100%}.hero{display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:8px 0}</style>
<div class="hero">${hero.map((name,i)=>'<figure><img src="screens/'+name+'" alt="'+['노트 리본 라이트','노트 리본 다크','오늘 라이트','오늘 다크'][i]+'"></figure>').join('')}</div>
${previous.has(version) ? `<h2>여러 Structure 사용하기</h2>
<p>구조에서 개인 또는 부서를 고르고 + Structure를 누릅니다. 이슈 불러오기로 같은 이슈를 여러 보드에 배치합니다. 부서는 이 볼트의 로컬 구분이며 서버에 공유되지 않습니다.</p>
<p>제목·상태·중요도는 모든 보드에 반영됩니다. 이 보드에서 제외하면 배치만 빠집니다. 원본 휴지통은 다른 보드에도 영향을 줍니다.</p>
<p>오늘 계획은 완료 포함 전체입니다. 상태줄의 오늘 남음은 미완료 수입니다. Ctrl K 검색에서 더 보기를 누르면 해당 그룹에 결과가 추가됩니다.</p>
<p>합성 데이터 평가용입니다. 업데이트와 복귀 전에는 Obsidian을 닫고 MI-Vault 전체를 별도로 복사합니다. ${previous.get(version)} 복귀 시에도 ${version}의 새 보드와 변경 기록이 든 복사본을 보관하세요.</p>` : ''}<h2>리본 사용법</h2><ol>
<li>노트나 오늘 일지에서 줄을 클릭하세요. 선택한 부분이 없으면 현재 줄 전체에 서식이 적용됩니다.</li>
<li>홈에서 글자색과 단락을 바꾸고 삽입에서 표와 이미지를 추가하세요. 셀을 선택하면 표 탭이 열립니다.</li>
<li>Ctrl+F1로 리본을 접거나 펼칩니다. 접은 상태에서는 선택 영역에 서식 띠가 나타납니다.</li>
<li>보기에서 모양과 밀도를 정합니다. 설정 → 모양 → 테마에서 MI Graphite를 선택할 수도 있습니다.</li></ol>` : ''}
${version.endsWith('-beta') ? '<p>베타 · M2 1차. 노트 표·차트, 단 편집, HTML과 평가 현황판. 0.1.2에서 Update.cmd로 업데이트할 수 있습니다. 먼저 설치 폴더를 백업하세요. 복귀 시 앱을 닫고 베타 작업본을 별도로 보관한 뒤 _rollback 아래 mi-planner-0.1.2 사본을 MI-Vault/.obsidian/plugins/mi-planner 위치에 복원하세요. HTML은 신뢰하는 문서만 여세요.</p>' : ''}
<p>Obsidian이 설치된 Windows PC에서 ZIP을 새 폴더에 모두 풉니다. 설치가 필요하면 Obsidian 공식 사이트에서 Windows 설치 파일을 받으세요.</p>
<ol>
<li><code>Start.cmd</code>를 실행합니다. 평소 쓰는 Obsidian이 열려 있어도 됩니다. 이 모드는 기존 프로필에 MI-Vault를 등록하며 네트워크를 차단하지 않습니다.</li>
<li>배포 출처를 확인하고 Obsidian에서 볼트를 신뢰합니다.</li>
<li>오늘 화면 위에서 내 이름을 입력하고 <b>시작하기</b>를 누릅니다. 시작 화면과 밀도는 <b>더 보기</b>에서 바꿀 수 있습니다. ${sample ? '이 볼트에는 합성 샘플이 이미 포함되어 있습니다.' : '예시가 필요하면 시작하기 대신 <b>예시로 둘러보기</b>를 선택하세요. 나중에 <b>MI: 예시 데이터 치우기</b>로 수정하지 않은 예시를 휴지통으로 옮길 수 있습니다.'}</li>
</ol>${version === '0.2.1' ? `
<h2>노트와 하위 노트</h2>
<ol>
<li>MI 탐색에서 다른 노트 이름 가운데로 노트를 끌어 놓습니다. 위·아래 가장자리는 같은 단계의 순서만 바꿉니다.</li>
<li>이름을 누르면 본문이 열립니다. 화살표로 하위를 접거나 펼치세요. 우클릭하면 새 하위 노트를 만들 수 있습니다.</li>
<li>파일 탐색기의 MI/노트에서도 폴더 이름을 누르면 같은 본문이 열립니다. Ctrl+클릭은 새 탭으로 엽니다.</li>
</ol>
<img src="screens/folder-row-dark.png" alt="MI 탐색과 하위 노트" width="800">
<img src="screens/explorer-light.png" alt="파일 탐색기의 폴더 노트" width="800">` : ''}
${includesMigration(version) ? '<h2>MI_Planner에서 옮기기</h2><p>설정 → MI_Planner에서 가져오기에서 미리보기 명령을 복사합니다. 원본을 백업하고 두 앱을 종료하세요. 이 설치 폴더의 명령 프롬프트에서 원본 폴더를 바꿔 실행하고 결과를 확인한 뒤 --apply를 붙입니다. Python 3.9 이상이 필요합니다. 보관 폴더에는 DB 사본이 생깁니다. <a href="tools/migrate/README.md">README</a></p>' : ''}
<p>처음에는 ${aurora(version) ? 'MI Aurora' : 'MI Graphite'} 다크 테마로 왼쪽에 MI 탐색, 가운데에 오늘, 오른쪽에 MI 상세가 열립니다. 단축키 충돌은 MI-Planner 설정에서 확인합니다.</p>
<h2>격리 시험</h2>
<p>모든 Obsidian을 종료하고 <code>Start-Isolated.cmd</code>를 실행합니다. 설치 폴더의 별도 프로필을 사용하고 외부 연결을 차단합니다. 두 실행기는 같은 MI-Vault를 열므로 시험용 ZIP은 별도 폴더에 풉니다.</p>
<h2>업데이트와 복구</h2>
<p>Obsidian을 종료하고 새 ZIP을 별도 폴더에 풉니다. 새 폴더의 <code>Update.cmd</code>를 실행하고 기존 <code>Start.cmd</code>가 있는 설치 폴더 경로를 입력합니다. ${aurora(version) ? '플러그인과 MI Aurora를 설치하며 기존 MI Graphite 선택은 Aurora로 전환합니다. 사용자 지정 테마 선택은 보존합니다. 복귀하려면 아래의 플러그인 복원과 함께 같은 백업의 appearance.json이 있으면 MI-Vault/.obsidian/에 복원하세요. 설치한 MI Aurora 폴더를 별도로 옮긴 후 같은 백업에 이전 테마가 있으면 themes 아래로 복원하세요.' : version.endsWith('-beta') ? '플러그인과 베타 버전 판독용 Pilot.Common.ps1을 백업 후 교체합니다. 복귀할 때 같은 백업 안의 Pilot.Common.ps1도 설치 폴더에 복원하세요. 볼트·테마·화면 배치는 유지합니다.' : '플러그인만 교체하므로 기존 볼트, 테마 설정, 화면 배치와 실행기는 유지됩니다.'} 0.1.0 설치의 Start.cmd는 업데이트 후에도 격리 모드입니다.</p>
<p>복구하려면 Obsidian을 종료하고 기존 설치의 <code>MI-Vault/.obsidian/plugins/mi-planner</code> 폴더를 다른 곳에 보관한 뒤 업데이트 시 표시된 <code>_rollback</code> 안의 이전 폴더를 같은 위치에 <code>mi-planner</code>라는 이름으로 복사합니다.</p>
${images.join('\n')}
</html>\n`);
}

function metadata(version, files) {
  return json({ version, ...(aurora(version) ? {aurora:Object.fromEntries(themeNames.map(name=>[name,sha256(files.get(auroraDir+'/'+name))]))}:{}), ...(version.endsWith('-beta') ? { commonSha256: sha256(files.get('Pilot.Common.ps1')) } : {}), plugin: Object.fromEntries(pluginFiles.map((name) => [name, sha256(files.get(`${pluginDir}/${name}`))])) });
}

function samplePath(path) {
  const parts = path.split('/').slice(2);
  return parts.length && parts.every((part) => !part.startsWith('.') || part === '.mi') &&
    parts.every((part) => !/^(node_modules|perf-vault|cache|qa|_rollback)$/i.test(part)) &&
    /\.(md|json|png|jpe?g|webp|gif)$/i.test(path);
}

export async function assemble(root, withSample = false) {
  const files = new Map();
  const version = parse(await bytes(join(root, 'plugin/package.json'))).version;
  if (typeof version !== 'string' || !semver.test(version)) throw new Error('Expected a X.Y.Z or X.Y.Z-beta package version');
  for (const name of pluginFiles) files.set(`${pluginDir}/${name}`, await bytes(join(root, 'plugin/dist', name), name === 'styles.css'));
  for (const name of ['manifest.json', 'theme.css']) files.set(`${themeDir}/${name}`, await bytes(join(root, 'theme/MI Graphite', name)));
  if (aurora(version)) for (const name of themeNames) files.set(auroraDir+'/'+name, await bytes(join(root,'theme/MI Aurora',name)));
  for (const [name, data] of configuration(version)) files.set(`MI-Vault/.obsidian/${name}`, json(data));
  for (const name of scripts) files.set(name, await scriptBytes(name, version));

  if (includesMigration(version)) for (const name of migrationFiles) files.set(name,await migrationBytes(name));
  if (withSample) {
    let count = 0;
    async function collect(folder, prefix) {
      await plainPath(folder, true);
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const path = `${prefix}/${entry.name}`;
        checkPath(path);
        if (entry.isDirectory()) await collect(join(folder, entry.name), path);
        else {
          if (!samplePath(path)) throw new Error(`Unexpected sample file: ${path}`);
          files.set(path, await bytes(join(folder, entry.name)));
          count++;
        }
      }
    }
    await collect(join(root, 'sample-vault/MI'), 'MI-Vault/MI');
    if (!count) throw new Error('Sample input is empty');
  }

  const screenDir = join(root, aurora(version) ? 'qa/screens/' + (previous.has(version) ? '040' : version.replaceAll('.', '')) : 'qa/screens/WP-19');
  await plainPath(screenDir, true);
  const screens = aurora(version) ? [...hero] : (await readdir(screenDir)).filter(name => name.endsWith('.png')).sort();
  for (const name of screens) files.set('screens/'+name, await bytes(join(screenDir,name)));
  if (version === '0.2.1') {
    for (const name of ['folder-row-dark.png','explorer-light.png','drop-in-dark.png']) {
      files.set('screens/' + name, await bytes(join(root,'qa/screens/021',name)));
      screens.push(name);
    }
  }
  if (version.endsWith('-beta') || version === '0.2.1') {
    for (const [wp, name] of [[20, 'dark-compact'], [21,'dark'], [22,'light'], [23,'dark']]) {
      const path = 'm2-' + wp + '.png';
      files.set('screens/' + path, await bytes(join(root,'qa/screens/WP-' + wp,name + '.png')));
      screens.push(path);
    }
  }
  files.set('README.html', readme(version, screens.sort(), withSample));
  files.set('pilot-release.json', metadata(version, files));
  await verifyContents(files, version);
  return { version, zip: writeZip(files) };
}

export async function verifyContents(files, version) {
  if (!semver.test(version)) throw new Error('Invalid release version');
  const releaseManifest = files.get(`${pluginDir}/manifest.json`);
  if (releaseManifest && parse(releaseManifest).version !== version) throw new Error('Unexpected manifest version');
  const required = [...scripts, ...(aurora(version) ? [...themeNames.map(n=>auroraDir+'/'+n), ...hero.map(n=>'screens/'+n)] : []), ...(includesMigration(version) ? migrationFiles : []), ...pluginFiles.map((name) => `${pluginDir}/${name}`),
    ...[...config.keys()].map((name) => `MI-Vault/.obsidian/${name}`),
    `${themeDir}/manifest.json`, `${themeDir}/theme.css`, 'README.html', 'pilot-release.json'];
  for (const path of required) {
    if (!files.has(path) || (!files.get(path).length && path !== `${pluginDir}/styles.css`)) {
      throw new Error(`Missing release file: ${path}`);
    }
  }
  const manifest = parse(files.get(`${pluginDir}/manifest.json`));
  if (manifest.id !== 'mi-planner' || manifest.version !== version ||
      typeof manifest.minAppVersion !== 'string' || manifest.minAppVersion.includes('-') || !semver.test(manifest.minAppVersion)) {
    throw new Error('Plugin ID, version or minimum Obsidian version is invalid');
  }
  if (aurora(version) && parse(files.get(auroraDir+'/manifest.json')).name !== 'MI Aurora') throw new Error('Invalid Aurora theme');
  if (parse(files.get(`${themeDir}/manifest.json`)).name !== 'MI Graphite') throw new Error('Invalid theme name');
  if (!files.get('pilot-release.json').equals(metadata(version, files))) throw new Error('Invalid plugin payload hashes');
  for (const name of scripts) {
    if (!files.get(name).equals(await scriptBytes(name, version))) throw new Error(`Unexpected launcher content: ${name}`);
  }
  if (includesMigration(version)) for (const name of migrationFiles) {
    if (!files.get(name)?.equals(await migrationBytes(name))) throw new Error('Migration file mismatch: ' + name);
  }
  for (const [name, data] of configuration(version)) {
    if (!files.get(`MI-Vault/.obsidian/${name}`).equals(json(data))) throw new Error(`Unexpected vault config: ${name}`);
  }
  const screens = [];
  let sample = false;
  for (const [path, data] of files) {
    checkPath(path);
    if (/^screens\/[^/]+\.png$/.test(path)) {
      if (data.length < 33 || !data.subarray(0, 8).equals(pngSignature) || data.readUInt32BE(8) !== 13 ||
          data.toString('ascii', 12, 16) !== 'IHDR' || !data.readUInt32BE(16) || !data.readUInt32BE(20)) {
        throw new Error(`Invalid PNG header: ${path}`);
      }
      screens.push(path);
    } else if (path.startsWith('MI-Vault/MI/') && samplePath(path)) sample = true;
    else if (!required.includes(path)) throw new Error(`Unexpected release entry: ${path}`);

    if (/\.(?:css|js|json|md|html|py)$/i.test(path)) {
      const content = utf8.decode(data);
      if (/(?:["'`\s(=:]|^)(?:[A-Za-z]:[\\/]|file:\/\/|\/(?:Users|home|tmp|private\/var)\/)|sourceMappingURL\s*=|-----BEGIN [A-Z ]*PRIVATE KEY-----/im.test(content) ||
          /(?:\bfetch\s*\(|\bnew\s+(?:WebSocket|EventSource)\s*\(|\burl\s*\()\s*['"`]?https?:\/\//i.test(content)) {
        throw new Error(`Local path, source map, key or external resource in: ${path}`);
      }
    }
  }
  if (!screens.length) throw new Error('WP-19 actual Obsidian PNG screenshots are required');
  if (!files.get('README.html').equals(readme(version, screens.sort(), sample))) throw new Error('Unexpected README version or screenshot references');
}

