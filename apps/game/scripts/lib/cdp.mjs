/**
 * Shared dev-script helpers: free ports, Vite and headless Chromium launch, CDP client.
 * Used by play-cannon.mjs and shot-revenge.mjs. Dev tooling only; not shipped.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export const CACHE = join(homedir(), 'Library/Caches/ms-playwright');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

export async function waitHttp(url, timeoutMs, check = () => true) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok && check(await r.text())) return;
    } catch {
      /* not up yet */
    }
    await sleep(300);
  }
  throw new Error(`timeout waiting for ${url}`);
}

/** Start `vite` for the game on a port (stdout/stderr discarded). */
export function startVite(gameDir, port, env = {}) {
  const vite = spawn(join(gameDir, 'node_modules/.bin/vite'), ['--port', String(port), '--strictPort'], {
    cwd: gameDir,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  vite.stdout.on('data', () => {});
  vite.stderr.on('data', () => {});
  return vite;
}

/** Path to the cached Playwright headless shell binary; throws if missing. */
export function chromeBinary() {
  const dir = join(CACHE, 'chromium_headless_shell-1247');
  const shellDir = readdirSync(dir).find((d) => d.startsWith('chrome-headless-shell-mac'));
  const bin = join(dir, shellDir, 'chrome-headless-shell');
  if (!existsSync(bin)) throw new Error(`missing browser at ${bin}`);
  return bin;
}

/** Launch headless Chromium with swiftshader WebGL and a fresh profile. Returns { proc, profile }. */
export function launchChrome({ port, winW, winH }) {
  const profile = mkdtempSync(join(tmpdir(), 'cdp-profile-'));
  const proc = spawn(
    chromeBinary(),
    [
      '--headless',
      '--no-sandbox',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      `--window-size=${winW},${winH}`,
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--no-first-run',
      '--mute-audio',
      'about:blank',
    ],
    // Own process group, so killChrome() also stops the helper processes (GPU, network) the browser spawns.
    { stdio: 'ignore', detached: true },
  );
  // A probe that dies on Ctrl+C or exits early must not leave the browser tree running.
  const stop = () => killChrome(proc);
  process.once('exit', stop);
  process.once('SIGINT', () => {
    stop();
    process.exit(130);
  });
  return { proc, profile };
}

/** Stops the browser and its helper processes (the whole process group). */
export function killChrome(proc) {
  try {
    process.kill(-proc.pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
}

/** Stop the Vite dev server started by startVite (SIGTERM, then SIGKILL if it lingers). */
export function killVite(proc) {
  try {
    proc.kill('SIGTERM');
  } catch {
    /* already gone */
  }
  setTimeout(() => {
    try {
      proc.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }, 1500).unref();
}

/** Attach to the first page target of a Chromium started with --remote-debugging-port=port. */
export async function connectPage(port) {
  await waitHttp(`http://127.0.0.1:${port}/json/version`, 30000);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.ready;
  return cdp;
}

export class Cdp {
  constructor(url) {
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    this.ws = new WebSocket(url);
    this.ready = new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = () => rej(new Error('CDP websocket error'));
    });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(`${m.error.message}`));
        else res(m.result);
      } else if (m.method) {
        for (const l of this.listeners) l(m);
      }
    };
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }

  on(fn) {
    this.listeners.push(fn);
  }
}
