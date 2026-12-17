import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export type Run = (args: string[]) => Promise<string>;
export type UpdateState = { kind: 'nogit' } | { kind: 'current' }
  | { kind: 'available'; latest: string } | { kind: 'error'; message: string };

export function isNewer(remote: string, local: string): boolean {
  const installed = local.split('.').map(Number);
  for (const [index, part] of remote.split('.').entries()) {
    const difference = Number(part) - installed[index];
    if (difference) return difference > 0;
  }
  return false;
}

export function gitRunner(dir: string): Run {
  return args => new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, ...args], {
      timeout: 30_000, windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never',
        GIT_ASKPASS: '', SSH_ASKPASS_REQUIRE: 'never' },
    }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const line = (stderr.trim() || error.message).split(/\r?\n/, 1)[0];
      reject(new Error(line.replace(/(https?:\/\/)[^/\s]+@/gi, '$1***@')));
    });
  });
}

export function isGitInstall(dir: string): boolean {
  return !!dir && existsSync(join(dir, '.git'));
}

function fetchDist(run: Run): Promise<string> {
  return run(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/dist:refs/remotes/origin/dist']);
}

export async function checkUpdate(dir: string, local: string, run = gitRunner(dir)): Promise<UpdateState> {
  if (!isGitInstall(dir)) return { kind: 'nogit' };
  try {
    await fetchDist(run);
    const latest = JSON.parse(await run(['show', 'origin/dist:manifest.json']))?.version;
    if (typeof latest !== 'string' || !/^\d+\.\d+\.\d+$/.test(latest)) {
      return { kind: 'error', message: 'Invalid dist manifest version' };
    }
    return isNewer(latest, local) ? { kind: 'available', latest } : { kind: 'current' };
  } catch (error) {
    return { kind: 'error', message: error instanceof Error ? error.message : String(error) };
  }
}

export async function applyUpdate(run: Run): Promise<void> {
  await fetchDist(run);
  await run(['merge', '--ff-only', 'refs/remotes/origin/dist']);
}
