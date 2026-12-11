#!/usr/bin/env node
// Starts all local apps (api, staff-web, public-web) together with prefixed output.
// Usage: node tools/dev/run-all.mjs [--no-db] [--dry-run]
import { execFileSync, spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_TARGETS = [
  { name: 'api', filter: '@hmsjd/api', url: 'http://127.0.0.1:3001/api/v1/health' },
  { name: 'staff-web', filter: '@hmsjd/staff-web', url: 'http://127.0.0.1:5173' },
  { name: 'public-web', filter: '@hmsjd/public-web', url: 'http://127.0.0.1:3000' },
];

function prefixStream(stream, label, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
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

export function runAll(argv = process.argv.slice(2)) {
  const skipDb = argv.includes('--no-db');
  const dryRun = argv.includes('--dry-run');

  if (dryRun) {
    for (const app of APP_TARGETS) {
      console.log(`[dry-run] pnpm --filter ${app.filter} dev (${app.url})`);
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

  for (const app of APP_TARGETS) {
    console.log(`[${app.name}] starting (${app.url})`);
    const child = spawn('pnpm', ['--filter', app.filter, 'dev'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ALLOW_TEST_TOKENS: process.env.ALLOW_TEST_TOKENS ?? 'true' },
    });
    prefixStream(child.stdout, app.name, process.stdout);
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
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runAll();
}
