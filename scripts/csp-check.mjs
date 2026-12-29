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
  ['/account-deletion', 200],
  ['/offline', 200],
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

async function checkPwa() {
  const manifestRes = await fetch(BASE + '/manifest.webmanifest', { signal: AbortSignal.timeout(20000) });
  const manifest = await manifestRes.json().catch(() => ({}));
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  ok(
    'manifest served with install metadata',
    manifestRes.status === 200 &&
      (manifestRes.headers.get('content-type') ?? '').includes('manifest+json') &&
      manifest.name === 'Mitora — Training Ledger' &&
      manifest.short_name === 'Mitora' &&
      manifest.display === 'standalone' &&
      manifest.start_url === '/today' &&
      manifest.scope === '/' &&
      icons.some((icon) => icon.sizes === '192x192' && icon.purpose === 'any') &&
      icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'any') &&
      icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable'),
    `${manifestRes.status} ${manifestRes.headers.get('content-type')} ${JSON.stringify(icons)}`,
  );

  const swRes = await fetch(BASE + '/sw.js', { signal: AbortSignal.timeout(20000) });
  const swText = await swRes.text();
  ok(
    'service worker served fresh at root scope',
    swRes.status === 200 &&
      /javascript/.test(swRes.headers.get('content-type') ?? '') &&
      /no-cache/.test(swRes.headers.get('cache-control') ?? '') &&
      swRes.headers.get('service-worker-allowed') === '/',
    `${swRes.status} ${swRes.headers.get('content-type')} ${swRes.headers.get('cache-control')} ${swRes.headers.get('service-worker-allowed')}`,
  );
  ok(
    'service worker keeps pages and APIs network-only',
    swText.includes("request.mode === 'navigate'") &&
      swText.includes("url.pathname.startsWith('/api/')") &&
      swText.includes("const OFFLINE_URL = '/offline'") &&
      !swText.includes('cache.put(request, response.clone())'),
  );

  const iconChecks = [
    ['/icons/icon-192.png', 192],
    ['/icons/icon-512.png', 512],
    ['/icons/maskable-192.png', 192],
    ['/icons/maskable-512.png', 512],
    ['/icons/apple-touch-icon.png', 180],
  ];
  for (const [path, size] of iconChecks) {
    const res = await fetch(BASE + path, { signal: AbortSignal.timeout(20000) });
    const bytes = Buffer.from(await res.arrayBuffer());
    const isPng = bytes.length > 24 && bytes.toString('hex', 0, 8) === '89504e470d0a1a0a';
    const width = isPng ? bytes.readUInt32BE(16) : 0;
    const height = isPng ? bytes.readUInt32BE(20) : 0;
    ok(
      `${path} is a ${size}px PNG`,
      res.status === 200 && (res.headers.get('content-type') ?? '').includes('image/png') && width === size && height === size,
      `${res.status} ${width}x${height}`,
    );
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
  await checkPwa();
  await checkChrome();
} catch (err) {
  fail++;
  console.error('SCRIPT ERROR', err);
} finally {
  console.log(`\nRESULT pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
}
