import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const BG = '#0b0c0a';
const VOLT = '#d8ff3e';
const INK = '#edeede';
const DARK = '#0c0e00';

function markSvg({ size = 64, maskable = false } = {}) {
  const inner = maskable
    ? `<rect x="14" y="14" width="36" height="36" rx="8" fill="${VOLT}"/>
       <path d="M18 46V18h6l8 14 8-14h6v28h-6V29l-8 13-8-13v17z" fill="${DARK}" transform="translate(4.9 6.9) scale(0.77)"/>`
    : `<rect x="6" y="6" width="52" height="52" fill="${VOLT}"/>
       <path d="M18 46V18h6l8 14 8-14h6v28h-6V29l-8 13-8-13v17z" fill="${DARK}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
    <rect width="64" height="64" fill="${BG}"/>
    ${inner}
  </svg>`;
}

function featureGraphicSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
    <rect width="1024" height="500" fill="${BG}"/>
    <rect width="1024" height="8" fill="${VOLT}"/>
    <g transform="translate(64 64)">
      <rect width="64" height="64" fill="${VOLT}"/>
      <path d="M18 46V18h6l8 14 8-14h6v28h-6V29l-8 13-8-13v17z" fill="${DARK}"/>
    </g>
    <text x="148" y="92" fill="${INK}" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="700" letter-spacing="8">MITORA</text>
    <text x="148" y="120" fill="#a2a897" font-family="Arial, Helvetica, sans-serif" font-size="14" letter-spacing="4">TRAINING LEDGER</text>
    <text x="64" y="250" fill="${INK}" font-family="Arial, Helvetica, sans-serif" font-size="72" font-weight="700" letter-spacing="-1">THE BAR DOES NOT</text>
    <text x="64" y="328" fill="${INK}" font-family="Arial, Helvetica, sans-serif" font-size="72" font-weight="700" letter-spacing="-1">MOVE ON <tspan fill="${VOLT}">VIBES.</tspan></text>
    <line x1="64" y1="380" x2="960" y2="380" stroke="#32372c" stroke-width="1"/>
    <text x="64" y="424" fill="#a2a897" font-family="Arial, Helvetica, sans-serif" font-size="23">Plan blocks. Log sets. Double progression picks the next load.</text>
    <text x="960" y="424" fill="${VOLT}" font-family="Arial, Helvetica, sans-serif" font-size="15" letter-spacing="2" text-anchor="end">MITORA-WELD.VERCEL.APP</text>
  </svg>`;
}

function splashSvg(width = 2732, height = 2732) {
  const short = Math.min(width, height);
  const mark = Math.round(short * 0.094);
  const cx = width / 2;
  const cy = height / 2;
  const markX = Math.round(cx - mark / 2);
  const markY = Math.round(cy - short * 0.10);
  const scale = mark / 64;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="${BG}"/>
    <g transform="translate(${markX} ${markY})">
      <rect width="${mark}" height="${mark}" fill="${VOLT}"/>
      <path d="M18 46V18h6l8 14 8-14h6v28h-6V29l-8 13-8-13v17z" fill="${DARK}" transform="scale(${scale})"/>
    </g>
    <text x="${cx}" y="${Math.round(markY + mark + short * 0.075)}" fill="${INK}" font-family="Arial, Helvetica, sans-serif" font-size="${Math.round(short * 0.024)}" font-weight="700" letter-spacing="${Math.round(short * 0.0066)}" text-anchor="middle">MITORA</text>
    <text x="${cx}" y="${Math.round(markY + mark + short * 0.098)}" fill="#a2a897" font-family="Arial, Helvetica, sans-serif" font-size="${Math.round(short * 0.010)}" letter-spacing="${Math.round(short * 0.0034)}" text-anchor="middle">TRAINING LEDGER</text>
  </svg>`;
}

function roundIconSvg(size = 512) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
    <rect width="64" height="64" fill="${BG}"/>
    <rect x="6" y="6" width="52" height="52" rx="26" fill="${VOLT}"/>
    <path d="M18 46V18h6l8 14 8-14h6v28h-6V29l-8 13-8-13v17z" fill="${DARK}" transform="translate(12.8 12.8) scale(0.6)"/>
  </svg>`;
}

function adaptiveForegroundSvg(size = 432) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 108 108">
    <rect x="24" y="24" width="60" height="60" rx="13" fill="${VOLT}"/>
    <path d="M18 46V18h6l8 14 8-14h6v28h-6V29l-8 13-8-13v17z" fill="${DARK}" transform="translate(13.75 17.2) scale(1.15)"/>
  </svg>`;
}

async function renderPng(svg, outPath, size, { flatten = true } = {}) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  let img = sharp(Buffer.from(svg));
  if (size) img = img.resize(size);
  if (flatten) img = img.flatten({ background: BG });
  await img.png({ compressionLevel: 9 }).toFile(outPath);
  console.log('wrote', outPath);
}

function renderMobileAssets() {
  const androidRes = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'res');
  const iosAssets = path.join(root, 'mobile', 'ios', 'App', 'App', 'Assets.xcassets');
  const jobs = [];

  if (fs.existsSync(androidRes)) {
    const launcher = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
    const foreground = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
    for (const [density, px] of Object.entries(launcher)) {
      jobs.push(renderPng(markSvg({ size: px }), path.join(androidRes, `mipmap-${density}`, 'ic_launcher.png'), px));
      jobs.push(renderPng(roundIconSvg(px), path.join(androidRes, `mipmap-${density}`, 'ic_launcher_round.png'), px));
    }
    for (const [density, px] of Object.entries(foreground)) {
      jobs.push(
        renderPng(adaptiveForegroundSvg(px), path.join(androidRes, `mipmap-${density}`, 'ic_launcher_foreground.png'), px, {
          flatten: false,
        }),
      );
    }
    const splashes = [
      [path.join(androidRes, 'drawable', 'splash.png'), 1080, 1920],
      [path.join(androidRes, 'drawable-land-mdpi', 'splash.png'), 480, 320],
      [path.join(androidRes, 'drawable-land-hdpi', 'splash.png'), 800, 480],
      [path.join(androidRes, 'drawable-land-xhdpi', 'splash.png'), 1280, 720],
      [path.join(androidRes, 'drawable-land-xxhdpi', 'splash.png'), 1600, 960],
      [path.join(androidRes, 'drawable-land-xxxhdpi', 'splash.png'), 1920, 1280],
      [path.join(androidRes, 'drawable-port-mdpi', 'splash.png'), 320, 480],
      [path.join(androidRes, 'drawable-port-hdpi', 'splash.png'), 480, 800],
      [path.join(androidRes, 'drawable-port-xhdpi', 'splash.png'), 720, 1280],
      [path.join(androidRes, 'drawable-port-xxhdpi', 'splash.png'), 960, 1600],
      [path.join(androidRes, 'drawable-port-xxxhdpi', 'splash.png'), 1280, 1920],
    ];
    for (const [out, w, h] of splashes) jobs.push(renderPng(splashSvg(w, h), out, null));
  }

  if (fs.existsSync(path.join(iosAssets, 'AppIcon.appiconset'))) {
    jobs.push(
      renderPng(
        markSvg({ size: 1024 }),
        path.join(iosAssets, 'AppIcon.appiconset', 'AppIcon-512@2x.png'),
        1024,
      ),
    );
    for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
      jobs.push(renderPng(splashSvg(2732, 2732), path.join(iosAssets, 'Splash.imageset', name), null));
    }
  }

  return Promise.all(jobs);
}

const root = process.cwd();
const iconsDir = path.join(root, 'public', 'icons');
const storeDir = path.join(root, 'store', 'assets');

await Promise.all([
  renderPng(markSvg({ size: 192 }), path.join(iconsDir, 'icon-192.png'), 192),
  renderPng(markSvg({ size: 512 }), path.join(iconsDir, 'icon-512.png'), 512),
  renderPng(markSvg({ size: 180 }), path.join(iconsDir, 'apple-touch-icon.png'), 180),
  renderPng(markSvg({ size: 192, maskable: true }), path.join(iconsDir, 'maskable-192.png'), 192),
  renderPng(markSvg({ size: 512, maskable: true }), path.join(iconsDir, 'maskable-512.png'), 512),
  renderPng(markSvg({ size: 1024 }), path.join(storeDir, 'app-icon-1024.png'), 1024),
  renderPng(markSvg({ size: 512 }), path.join(storeDir, 'play-icon-512.png'), 512),
  renderPng(featureGraphicSvg(), path.join(storeDir, 'feature-graphic-1024x500.png'), null),
  renderPng(splashSvg(2732, 2732), path.join(storeDir, 'splash-2732x2732.png'), null),
]);
await renderMobileAssets();
