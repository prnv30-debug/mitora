import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const PAGES = [
  ['/', 200],
  ['/login', 200],
  ['/register', 200],
  ['/forgot-password', 200],
  ['/reset-password', 200],
  ['/verify-email', 200],
  ['/privacy', 200],
  ['/terms', 200],
  ['/does-not-exist', 404],
];

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra); }
}

const candidates = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const chromePath = candidates.find((p) => fs.existsSync(p));

async function checkServer() {
  for (const [page, expected] of PAGES) {
    const res = await fetch(BASE + page, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
    const html = await res.text();
    const csp = res.headers.get('content-security-policy') ?? '';
    ok(`${page} status ${expected}`, res.status === expected, `got ${res.status}`);
    ok(`${page} CSP nonce + strict-dynamic`, /'nonce-[A-Za-z0-9+/=]+'/.test(csp) && csp.includes("'strict-dynamic'") && csp.includes("object-src 'none'") && csp.includes("frame-ancestors 'none'"));
    const scriptTags = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
    const nonced = scriptTags.filter((t) => /\snonce="[^"]+"/.test(t)).length;
    ok(`${page} all script tags nonced`, scriptTags.length > 0 && nonced === scriptTags.length, `${nonced}/${scriptTags.length}`);
    const headers = ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy', 'strict-transport-security', 'cross-origin-opener-policy', 'cross-origin-resource-policy'];
    ok(`${page} security headers present`, headers.every((h) => res.headers.get(h)), headers.filter((h) => !res.headers.get(h)).join(','));
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function checkChrome() {
  if (!chromePath) {
    console.log('SKIP browser CSP check: Chrome/Chromium not found');
    return;
  }
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mitora-csp-'));
  const chrome = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile,
    'about:blank',
  ], { stdio: 'ignore', detached: process.platform !== 'win32' });

  let ws;
  let id = 0;
  const pending = new Map();
  let loadResolvers = [];
  let errors = [];
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1000) });
        if (res.ok) { ready = true; break; }
      } catch {}
      await sleep(250);
    }
    if (!ready) throw new Error('Chrome remote debugging did not start');

    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
      if (msg.method === 'Page.loadEventFired') {
        for (const resolve of loadResolvers) resolve();
        loadResolvers = [];
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        errors.push({ text: msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || 'exception', url: '' });
      }
      if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) {
        errors.push({ text: msg.params.entry.text, url: msg.params.entry.url || '' });
      }
      if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
        errors.push({ text: msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '), url: '' });
      }
    };
    const send = (method, params = {}) => new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Page.enable');

    for (const [page] of PAGES) {
      errors = [];
      const loaded = new Promise((resolve) => loadResolvers.push(resolve));
      await send('Page.navigate', { url: BASE + page });
      await Promise.race([loaded, sleep(15000)]);
      await sleep(1200);
      const evalRes = await send('Runtime.evaluate', {
        expression: `(() => {
          const el = document.querySelector('form') || document.querySelector('a');
          return {
            title: document.title,
            hydrated: el ? Object.keys(el).some((k) => k.startsWith('__reactFiber') || k.startsWith('__reactProps')) : false,
          };
        })()`,
        returnByValue: true,
      });
      const value = evalRes.result?.result?.value ?? {};
      const realErrors = errors.filter(({ text, url }) => {
        if (/_vercel\/speed-insights/.test(`${text} ${url}`)) return false;
        if (page === '/does-not-exist' && /Failed to load resource: the server responded with a status of 404/.test(text) && (!url || url === BASE + page)) return false;
        return true;
      }).map(({ text, url }) => (url ? `${text} [${url}]` : text));
      ok(`${page} hydrated`, value.hydrated === true, JSON.stringify(value));
      ok(`${page} no console/CSP errors`, realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
    }
  } finally {
    try { ws?.close(); } catch {}
    try {
      if (chrome.pid) {
        if (process.platform !== 'win32') process.kill(-chrome.pid, 'SIGKILL');
        else chrome.kill('SIGKILL');
      }
    } catch {}
    await sleep(250);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
}

try {
  console.log(`CSP/browser check against ${BASE}`);
  await checkServer();
  await checkChrome();
} catch (err) {
  fail++;
  console.error('SCRIPT ERROR', err);
} finally {
  console.log(`\nRESULT pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
}
