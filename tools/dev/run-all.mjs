#!/usr/bin/env node
// Starts all local apps (api, staff-web, public-web) together with prefixed output.
// Usage: node tools/dev/run-all.mjs [--no-db] [--dry-run]
//        node tools/dev/run-all.mjs --demo [--no-open]   (one click: made-up data in memory, no Docker, opens the browser)
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The project pins one Node version in .nvmrc. A shell that still has another version (for example 20) cannot run the
 * API's TypeScript, so look for the pinned version where nvm keeps it. Returns the path to that node, or null.
 */
export function findPinnedNode(pinned, { home = homedir(), exists = existsSync, nvmDir = process.env.NVM_DIR } = {}) {
  const want = pinned.replace(/^v/, '').trim();
  const roots = [nvmDir, join(home, '.nvm')].filter(Boolean);
  for (const root of roots) {
    const candidate = join(root, 'versions', 'node', `v${want}`, 'bin', 'node');
    if (exists(candidate)) return candidate;
  }
  return null;
}

/** Re-runs this command with the pinned Node when the current one is different; exits with a clear message if it is missing. */
function ensurePinnedNode() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  let pinned;
  try {
    pinned = readFileSync(join(root, '.nvmrc'), 'utf8').trim().replace(/^v/, '');
  } catch {
    return;
  }
  if (process.versions.node === pinned || process.env.HMSJD_NODE_REEXEC) return;
  const node = findPinnedNode(pinned);
  if (!node) {
    console.error(`This project needs Node ${pinned} (you have ${process.versions.node}). Run: nvm install && nvm use`);
    process.exit(1);
  }
  console.log(`[node] using Node ${pinned} (this shell has ${process.versions.node})`);
  const r = spawnSync(node, process.argv.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, PATH: `${dirname(node)}:${process.env.PATH}`, HMSJD_NODE_REEXEC: '1' },
  });
  process.exit(r.status ?? 1);
}

export const APP_TARGETS = [
  { name: 'api', filter: '@hmsjd/api', url: 'http://127.0.0.1:3001/api/v1/health' },
  { name: 'staff-web', filter: '@hmsjd/staff-web', url: 'http://127.0.0.1:5173' },
  { name: 'public-web', filter: '@hmsjd/public-web', url: 'http://127.0.0.1:3000' },
];

function prefixStream(stream, label, target, onLine) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (onLine?.(line)) continue;
      target.write(`[${label}] ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer) {
      target.write(`[${label}] ${buffer}\n`);
    }
  });
}

function tryStartPostgres() {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' });
    console.log('[db] starting PostgreSQL via docker compose...');
    execFileSync('docker', ['compose', 'up', '-d', 'postgres'], { stdio: 'inherit' });
  } catch {
    console.log('[db] Docker is not running; starting apps without PostgreSQL container.');
  }
}

/** What a demo run starts for the API: the seeded in-memory server instead of the real one. */
export const DEMO_API_COMMAND = ['node', ['tools/dev/demo-api.mjs']];

async function waitFor(url, timeoutMs = 120_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function openInBrowser(url) {
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  try {
    spawn(opener, [url], { stdio: 'ignore', detached: true, shell: process.platform === 'win32' }).unref();
  } catch {
    // no browser to open; the links are printed
  }
}

async function announceDemo(getInfo, open) {
  const ready = await Promise.all(APP_TARGETS.map((a) => waitFor(a.url)));
  for (let i = 0; i < 50 && !getInfo(); i += 1) await new Promise((r) => setTimeout(r, 200));
  const info = getInfo();
  if (ready.includes(false)) {
    console.error('[demo] something did not start in time; see the lines above.');
    return;
  }
  const staff = 'http://127.0.0.1:5173';
  const publicPage = info ? `http://127.0.0.1:3000/reports/${info.institutionId}/${info.month}` : 'http://127.0.0.1:3000';
  const lines = [
    '',
    '  Hamari Masjid demo is ready (made-up data, kept in memory; stops when you press Ctrl+C)',
    `  Staff app    ${staff}   (sign in with a number below, then any PIN of 4+ digits)`,
    `  Public page  ${publicPage}`,
    `  API          http://127.0.0.1:3001`,
    ...(info?.logins ?? []).map((l) => `    ${l.phone}  ${l.role}`),
    '',
  ];
  console.log(lines.join('\n'));
  if (open) {
    openInBrowser(staff);
    openInBrowser(publicPage);
  }
}

export function runAll(argv = process.argv.slice(2)) {
  const demo = argv.includes('--demo');
  const skipDb = argv.includes('--no-db') || demo;
  const dryRun = argv.includes('--dry-run');
  const open = !argv.includes('--no-open');

  if (dryRun) {
    for (const app of APP_TARGETS) {
      const what = demo && app.name === 'api' ? DEMO_API_COMMAND.flat().join(' ') : `pnpm --filter ${app.filter} dev`;
      console.log(`[dry-run] ${what} (${app.url})`);
    }
    return;
  }

  if (!skipDb) {
    tryStartPostgres();
  }

  const children = [];
  let shuttingDown = false;

  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of children) {
      if (!child.killed) {
        child.kill(signal);
      }
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  let demoInfo = null;
  for (const app of APP_TARGETS) {
    console.log(`[${app.name}] starting (${app.url})`);
    const [cmd, args] = demo && app.name === 'api' ? DEMO_API_COMMAND : ['pnpm', ['--filter', app.filter, 'dev']];
    const child = spawn(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ALLOW_TEST_TOKENS: process.env.ALLOW_TEST_TOKENS ?? 'true' },
    });
    prefixStream(child.stdout, app.name, process.stdout, (line) => {
      // The demo keeps the console readable: routine API request logs are dropped.
      if (demo && app.name === 'api' && /^\{"level":(10|20|30),/.test(line)) return true;
      if (!line.startsWith('DEMO_READY ')) return false;
      demoInfo = JSON.parse(line.slice('DEMO_READY '.length));
      return true;
    });
    prefixStream(child.stderr, app.name, process.stderr);
    child.on('exit', (code) => {
      if (!shuttingDown && code && code !== 0) {
        console.error(`[${app.name}] exited with code ${code}`);
        shutdown('SIGTERM');
        process.exitCode = code;
      }
    });
    children.push(child);
  }

  if (demo) void announceDemo(() => demoInfo, open);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensurePinnedNode();
  runAll();
}
