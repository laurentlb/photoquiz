// Lance le serveur PHP intégré sur public/, avec un dossier de données jetable.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PHP = process.env.PHP || 'php';

/** Options -d nécessaires si pdo_sqlite n'est pas chargé (PHP Windows sans php.ini). */
export function phpArgs() {
  const modules = execFileSync(PHP, ['-m'], { encoding: 'utf8' });
  if (/^pdo_sqlite$/m.test(modules)) return [];
  const phpPath = execFileSync(PHP, ['-r', 'echo PHP_BINARY;'], { encoding: 'utf8' });
  return ['-d', `extension_dir=${join(dirname(phpPath), 'ext')}`, '-d', 'extension=pdo_sqlite'];
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

export async function startServer({ dataDir, port } = {}) {
  const ownData = !dataDir;
  dataDir ??= mkdtempSync(join(tmpdir(), 'photoquiz-'));
  port ??= await freePort();
  const proc = spawn(PHP, [...phpArgs(), '-S', `127.0.0.1:${port}`, '-t', join(ROOT, 'public')], {
    env: { ...process.env, PHOTOQUIZ_DATA_DIR: dataDir },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  proc.stderr.on('data', d => { stderr += d; });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(url + '/api.php?a=status');
      break;
    } catch {
      if (proc.exitCode !== null) throw new Error('PHP ne démarre pas :\n' + stderr);
      await new Promise(r => setTimeout(r, 100));
    }
  }
  return {
    url,
    dataDir,
    logs: () => stderr,
    async stop() {
      proc.kill();
      await new Promise(r => proc.once('exit', r));
      if (ownData) rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** Client HTTP qui garde le cookie de session, comme un navigateur. */
export class Client {
  constructor(base) {
    this.base = base;
    this.cookie = '';
  }

  async raw(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await fetch(this.base + path, { ...opts, headers });
    const set = res.headers.getSetCookie?.() || [];
    for (const c of set) {
      const [pair] = c.split(';');
      if (pair.endsWith('=deleted')) this.cookie = '';
      else this.cookie = pair;
    }
    return res;
  }

  async api(action, body, params = {}) {
    const qs = new URLSearchParams({ a: action, ...params });
    const opts = { headers: { 'X-Photoquiz': '1' } };
    if (body instanceof FormData) {
      opts.method = 'POST';
      opts.body = body;
    } else if (body !== undefined) {
      opts.method = 'POST';
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await this.raw('/api.php?' + qs, opts);
    return { status: res.status, data: await res.json() };
  }
}
