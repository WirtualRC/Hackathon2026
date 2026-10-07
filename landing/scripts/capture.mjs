// Captures dispatcher screenshots (and optionally a fly-over clip) for the landing preview.
// Needs the backend (uvicorn :8000, with some history, e.g. scripts.fake_history) and the
// dispatcher dev server: `cd frontend && npx vite --port 5175`.
// Usage: npm run capture [-- --only overview,incident] [--video] [--base http://localhost:5175]
//        [--login admin:admin]
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const value = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};

const base = value('base') ?? 'http://localhost:5175';
const [login, password] = (value('login') ?? 'admin:admin').split(':');
const out = resolve(value('out') ?? 'public/media');
const only = value('only')?.split(',');
const W = 1920;
const H = 1080;

/** Calls the dispatcher API with the session token of the logged-in page. */
async function apiPost(page, path, body) {
  return page.evaluate(
    async ({ path, body }) => {
      const { token } = JSON.parse(localStorage.getItem('logistics.auth') ?? '{}');
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: body ? JSON.stringify(body) : undefined,
      });
      return res.status;
    },
    { path, body },
  );
}

/** Frame name → dispatcher URL (dev params from frontend/src/app/useDevUrlActions.ts). */
const shots = [
  { name: 'overview', path: '/', wait: 9000 },
  { name: 'building', path: '/?enter=4&floor=1', wait: 9000 },
  { name: 'heatmap', path: '/?layers=heatmap,tracks', wait: 10000 },
  { name: 'history', path: '/?replay=20', wait: 10000 },
  { name: 'analytics', path: '/analytics', wait: 8000 },
  {
    name: 'journal',
    path: '/incidents',
    wait: 5000,
    // Show the whole log: drop the default status filter and pick the widest period.
    async during(page) {
      const remove = page.locator('[class*="Pill-remove"]');
      while ((await remove.count()) > 0) await remove.first().click();
      await page.getByText('Всё', { exact: true }).click();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(2500);
    },
  },
  {
    name: 'incident',
    path: '/',
    wait: 5000,
    // The fire scenario raises a critical incident; the dispatcher flies the camera to it.
    async during(page) {
      await apiPost(page, '/api/demo/sim', { speed: 5 });
      await apiPost(page, '/api/demo/scenarios/fire_warehouse/run');
      await page.waitForTimeout(16000);
    },
    async after(page) {
      await apiPost(page, '/api/demo/stop');
      await apiPost(page, '/api/demo/sim', { speed: 1 });
    },
  },
];

/** PNG screenshot → WebP via the browser's own encoder (no image libraries needed). */
async function toWebp(page, png, quality = 0.86) {
  const dataUrl = await page.evaluate(
    async ({ b64, quality }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', quality);
    },
    { b64: png.toString('base64'), quality },
  );
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));

// Leftover test entries from the shared dev database (codes like "sdfsd") stay out of the frames.
await page.route('**/api/scene', async (route) => {
  const res = await route.fetch();
  const scene = await res.json();
  const keep = new Set(
    scene.buildings.filter((b) => /^[A-Z]{2,4}-\d+$/.test(b.code)).map((b) => b.id),
  );
  scene.buildings = scene.buildings.filter((b) => keep.has(b.id));
  scene.sensors = scene.sensors.filter((x) => x.building_id == null || keep.has(x.building_id));
  await route.fulfill({ response: res, json: scene });
});

await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
await page.getByLabel('Логин').fill(login);
await page.getByLabel('Пароль').fill(password);
await page.keyboard.press('Enter');
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });

for (const shot of shots) {
  if (only && !only.includes(shot.name)) continue;
  await page.goto(base + shot.path, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(shot.wait);
  await shot.during?.(page);
  const png = await page.screenshot();
  await shot.after?.(page);
  const webp = await toWebp(page, png);
  await writeFile(join(out, `${shot.name}.webp`), webp);
  console.log(`${shot.name}.webp  ${(webp.length / 1024).toFixed(0)} KB`);
}

if (flag('video')) await recordFlyover(page);
await browser.close();

/** Camera tour (`?tour=1`) recorded from the screencast and encoded to WebM with Playwright's ffmpeg. */
async function recordFlyover(page) {
  const msp = join(process.env.LOCALAPPDATA ?? join(homedir(), '.cache'), 'ms-playwright');
  const ffDir = readdirSync(msp).find((d) => d.startsWith('ffmpeg'));
  if (!ffDir) {
    console.log('ffmpeg from ms-playwright not found, skipping video');
    return;
  }
  const ffmpeg = join(
    msp,
    ffDir,
    process.platform === 'win32' ? 'ffmpeg-win64.exe' : 'ffmpeg-linux',
  );
  const seconds = Number(value('seconds') ?? 24);
  const fps = 25;

  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`${base}/?tour=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(7000);
  // Hide UI chrome so only the scene is recorded.
  await page.addStyleTag({ content: 'body * { visibility: hidden !important; }' });
  await page.evaluate(() => {
    const canvases = [...document.querySelectorAll('canvas')];
    const scene = canvases.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    scene?.style.setProperty('visibility', 'visible', 'important');
  });

  const enc = spawn(
    ffmpeg,
    [
      '-y',
      '-f',
      'image2pipe',
      '-c:v',
      'mjpeg',
      '-r',
      String(fps),
      '-i',
      'pipe:0',
      '-c:v',
      'libvpx',
      '-b:v',
      '2400k',
      '-crf',
      '12',
      '-deadline',
      'good',
      '-an',
      join(out, 'flyover.webm'),
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  );
  const encoded = new Promise((r) => enc.on('close', r));
  enc.on('error', (e) => console.log(`ffmpeg: ${e.message}`));

  const cdp = await page.context().newCDPSession(page);
  let last = null;
  let lastTs = 0;
  const frames = [];
  cdp.on('Page.screencastFrame', async ({ data, sessionId, metadata }) => {
    frames.push({ data: Buffer.from(data, 'base64'), ts: metadata.timestamp });
    await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  console.log('recording…');
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
  await page.waitForTimeout(seconds * 1000);
  await cdp.send('Page.stopScreencast');

  // Resample to a constant frame rate by repeating the latest frame.
  const t0 = frames[0]?.ts ?? 0;
  let i = 0;
  for (let k = 0; k < seconds * fps; k++) {
    const t = t0 + k / fps;
    while (i < frames.length && frames[i].ts <= t) last = frames[i++];
    if (last) enc.stdin.write(last.data);
    lastTs = t;
  }
  enc.stdin.end();
  await encoded;
  console.log(`flyover.webm  ${frames.length} source frames, ${(lastTs - t0).toFixed(1)} s`);
}
