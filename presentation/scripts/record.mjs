// Records the clips and screenshots used in the deck into presentation/media/.
// Needs: backend (uvicorn :8000), dispatcher dev server (`cd frontend && npx vite --port 5175`),
// landing dev server (`cd landing && npm run dev`, :5174) and ffmpeg with libx264 in PATH.
// Usage: npm run record [-- --only landing-hero,incident] [--login admin:admin]
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
const value = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const only = value('only')?.split(',');
const want = (name) => !only || only.includes(name);
const dispatcher = value('dispatcher') ?? 'http://localhost:5175';
const landing = value('landing') ?? 'http://localhost:5174';
const [login, password] = (value('login') ?? 'admin:admin').split(':');
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const out = resolve(import.meta.dirname, '../media');
const W = 1920;
const H = 1080;
const FPS = 30;

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'],
});

/**
 * Records the page for `seconds` while `during` runs, resampled to a constant frame rate
 * (the screencast only sends frames when something changes) and encoded to H.264 MP4.
 */
async function record(page, name, seconds, during = async () => {}, { skip = 0 } = {}) {
  const file = join(out, `${name}.mp4`);
  const enc = spawn(
    ffmpeg,
    ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(FPS)]
      .concat(['-i', 'pipe:0', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18'])
      .concat(['-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', file]),
    { stdio: ['pipe', 'ignore', 'inherit'] },
  );
  const encoded = new Promise((r) => enc.on('close', r));
  enc.on('error', (e) => console.log(`ffmpeg: ${e.message}`));

  const cdp = await page.context().newCDPSession(page);
  let prev = null;
  let next = null;
  let written = 0;
  let received = 0;
  let skipped = 0;
  const total = seconds * FPS;
  cdp.on('Page.screencastFrame', async ({ data, sessionId, metadata }) => {
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    const frame = Buffer.from(data, 'base64');
    received++;
    next ??= metadata.timestamp;
    while (prev && next <= metadata.timestamp && written < total) {
      // The first `skip` seconds are dropped (e.g. the blank page before the landing renders).
      if (skipped < skip * FPS) skipped++;
      else {
        enc.stdin.write(prev);
        written++;
      }
      next += 1 / FPS;
    }
    prev = frame;
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 90,
    maxWidth: W,
    maxHeight: H,
    everyNthFrame: 1,
  });
  const started = Date.now();
  await Promise.all([during(page), page.waitForTimeout((seconds + skip) * 1000)]);
  await cdp.send('Page.stopScreencast');
  await cdp.detach().catch(() => {});
  // Pad the tail with the last frame if the screencast went quiet near the end.
  while (prev && written < total) {
    enc.stdin.write(prev);
    written++;
  }
  enc.stdin.end();
  await encoded;
  const took = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`${name}.mp4  ${received} source frames → ${written} (${took} s)`);
}

async function shot(page, name) {
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log(`${name}.png`);
}

/** Hides everything but the largest canvas: a clean 3D background without UI. */
async function sceneOnly(page) {
  await page.addStyleTag({ content: 'body * { visibility: hidden !important; }' });
  await page.evaluate(() => {
    const canvases = [...document.querySelectorAll('canvas')];
    const scene = canvases.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    scene?.style.setProperty('visibility', 'visible', 'important');
  });
}

/**
 * Scrolls through `keys` ([seconds, y] pairs, eased between them) with wheel events.
 * The deltas come from the plan, not from the page: Lenis lags behind `scrollY`, and
 * correcting against it overshoots and skips whole chapters.
 */
async function glide(page, keys) {
  const at = (t) => {
    const k = keys.findIndex(([kt]) => kt >= t);
    if (k <= 0) return k === 0 ? keys[0][1] : keys.at(-1)[1];
    const [t0, y0] = keys[k - 1];
    const [t1, y1] = keys[k];
    const u = (t - t0) / (t1 - t0);
    return y0 + (y1 - y0) * u * u * (3 - 2 * u);
  };
  const start = Date.now();
  const end = keys.at(-1)[0];
  let sent = at(0);
  for (;;) {
    const t = (Date.now() - start) / 1000;
    const y = at(Math.min(t, end));
    // Lenis multiplies wheel deltas by its wheelMultiplier (0.9).
    if (y !== sent) await page.mouse.wheel(0, (y - sent) / 0.9);
    sent = y;
    if (t >= end) break;
    await page.waitForTimeout(1000 / 30);
  }
}

/**
 * Lighter story for the big screen: the landing darkens the scene into the dispatcher palette
 * during the story; here the palette only goes `dim` of the way (story effects stay on) and
 * the chapter text turns dark. Done by patching the dev server's modules for this page only,
 * the landing itself is unchanged.
 */
async function lightStory(page, dim) {
  await page.route(/\/src\/hero\/(HeroCanvas\.tsx|site\/Ground\.tsx|site\/PlanLines\.tsx)/, async (route) => {
    const res = await route.fetch();
    const body = (await res.text())
      .replace('const k = fx.dispatch;', `const k = fx.dispatch * ${dim};`)
      .replace('groundColor.night, fx.dispatch)', `groundColor.night, fx.dispatch * ${dim})`)
      .replace('inkNight, fx.dispatch)', `inkNight, fx.dispatch * ${dim})`);
    await route.fulfill({ response: res, body });
  });
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const css = document.createElement('style');
      css.textContent = [
        '[class*="chapters"]::before { background: linear-gradient(90deg, rgb(237 240 243 / 90%), rgb(237 240 243 / 0%)) !important; }',
        '[class*="chapterTitle"] { color: #13203b !important; }',
        '[class*="chapterText"], [class*="chapterStep"] { color: #46526d !important; }',
      ].join('\n');
      document.head.append(css);
    });
  });
}

// ---------------------------------------------------------------- landing

async function landingClips() {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => console.log(`[landing] ${e.message}`));

  if (want('landing-hero')) {
    // The intro plays once per load: logo drawn as a plan, buildings rise, headline comes in.
    // For the title slide only the logo and the headline stay: nav links, the CTA, the lead
    // and the hero buttons are hidden (!important beats GSAP's inline visibility).
    const hero = await browser.newPage({ viewport: { width: W, height: H } });
    await hero.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const css = document.createElement('style');
        css.textContent =
          'header nav, header a[href="#order"], #top h1 ~ * { visibility: hidden !important; }';
        document.head.append(css);
      });
    });
    await hero.goto(landing, { waitUntil: 'commit' });
    await record(hero, 'landing-hero', 15, undefined, { skip: 0.5 });
    await hero.close();
  }

  if (want('landing-loop')) {
    await page.goto(landing, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(8000);
    await sceneOnly(page);
    await page.waitForTimeout(500);
    await record(page, 'landing-loop', 12);
  }

  if (want('landing-tour')) {
    // A fresh context, so the patched modules are not served from an earlier page's cache.
    const ctx = await browser.newContext({ viewport: { width: W, height: H } });
    const tour = await ctx.newPage();
    await lightStory(tour, Number(value('dim') ?? 0.25));
    await tour.goto(landing, { waitUntil: 'domcontentloaded' });
    await tour.waitForTimeout(7500);
    await tour.mouse.move(W / 2, H / 2);
    const y = await tour.evaluate(() => {
      const top = (id) => document.getElementById(id)?.offsetTop ?? 0;
      const world = document.getElementById('top');
      const dist = world.offsetHeight - window.innerHeight;
      return {
        // Story progress p → scroll position (chapter windows: landing/src/hero/storyTimeline.ts).
        p: [0, 0.16, 0.36, 0.56, 0.75, 0.915, 1].map((p) => world.offsetTop + p * dist),
        preview: top('preview'),
        sensors: top('sensors'),
        pricing: top('pricing'),
      };
    });
    // Each chapter gets time to play out, the last one (analytics) included.
    const keys = [
      [0.8, y.p[0]], [4.5, y.p[1]], [6.5, y.p[1]], [9.5, y.p[2]], [11.5, y.p[2]], [14.5, y.p[3]],
      [16.5, y.p[3]], [20.5, y.p[4]], [22.5, y.p[4]], [25.5, y.p[5]], [28.5, y.p[5]], [30.5, y.p[6]],
      [32.5, y.preview], [35, y.preview], [38, y.sensors], [40, y.sensors], [42.5, y.pricing],
    ];
    await record(tour, 'landing-tour', 44, () => glide(tour, keys));
    await ctx.close();
  }
  await page.close();
}

// ---------------------------------------------------------------- dispatcher

async function api(page, method, path, body) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const { token } = JSON.parse(localStorage.getItem('logistics.auth') ?? '{}');
      const res = await fetch(path, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: body ? JSON.stringify(body) : undefined,
      });
      return res.status;
    },
    { method, path, body },
  );
}

/** Collapses the dispatcher side panels by title, so the scene gets the whole width. */
async function collapsePanels(page, titles) {
  for (const title of titles) {
    await page.locator('[class*="panelHeader"]', { hasText: title }).getByRole('button').click();
  }
  await page.mouse.move(W / 2, 20); // off the buttons, or a tooltip stays in the shot
  await page.waitForTimeout(1500);
}

async function dispatcherClips() {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => console.log(`[dispatcher] ${e.message}`));
  // Leftover test entries from the shared dev database stay out of the frames.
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

  await page.goto(`${dispatcher}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Логин').fill(login);
  await page.getByLabel('Пароль').fill(password);
  await page.keyboard.press('Enter');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await api(page, 'POST', '/api/demo/stop');
  await api(page, 'POST', '/api/demo/sim', { speed: 1 });

  const open = async (path, wait = 9000) => {
    await page.goto(dispatcher + path, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(wait);
  };

  if (want('overview')) {
    await open('/');
    await shot(page, 'overview');
  }

  if (want('flyover')) {
    await open('/?tour=1', 7000);
    await record(page, 'flyover', 24);
  }

  if (want('building')) {
    // Select a building (camera flies in), enter it and switch floors. Default: PR-2, the busiest.
    await open(`/?select=building:${value('building') ?? 8}`, 8000);
    await collapsePanels(page, ['Показатели', 'Инциденты']);
    await record(page, 'building', 20, async () => {
      await page.waitForTimeout(1500);
      await page.getByRole('button', { name: 'Войти в здание' }).click();
      await page.waitForTimeout(6000);
      for (const floor of (value('floors') ?? '2,1').split(',')) {
        await page
          .locator('.mantine-SegmentedControl-label', { hasText: new RegExp(`^${floor}$`) })
          .click();
        await page.waitForTimeout(4500);
      }
    });
  }

  if (want('analytics')) {
    await open('/analytics', 8000);
    await shot(page, 'analytics');
  }

  if (want('journal')) {
    await open('/incidents', 5000);
    const remove = page.locator('[class*="Pill-remove"]');
    while ((await remove.count()) > 0) await remove.first().click();
    await page.getByText('Всё', { exact: true }).click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(2500);
    await shot(page, 'journal');
  }

  if (want('incident')) {
    // Fire on the warehouse: smoke rises, a critical incident, the camera flies to it.
    await open('/', 8000);
    await api(page, 'POST', '/api/demo/sim', { speed: 5 });
    await record(page, 'incident', 26, async () => {
      await page.waitForTimeout(1000);
      await api(page, 'POST', '/api/demo/scenarios/fire_warehouse/run');
      await page.waitForTimeout(19000);
      const accept = page.getByRole('button', { name: 'Принять', exact: true }).first();
      await accept.click({ timeout: 3000 }).catch(() => console.log('no "Принять" button'));
    });
    await api(page, 'POST', '/api/demo/sim', { speed: 1 });
    await page.waitForTimeout(4000);
    await shot(page, 'incident');
  }

  if (want('history')) {
    // Rewind ~20 minutes and play them back at ×60: the whole yard in fast motion.
    // The incident feed on the right is collapsed so the scene gets the room.
    // Camera close over the roads between the checkpoint and the warehouses, tracks on.
    const look = value('look') ?? '290,150,420';
    const layers = value('layers') ?? 'tracks';
    await open(`/?replay=${value('replay') ?? 22}&look=${look}&layers=${layers}`, 9000);
    await collapsePanels(page, ['Инциденты']);
    await record(page, 'history', 20, async () => {
      await page.waitForTimeout(800);
      await page.getByText('×60', { exact: true }).click();
      const play = page.getByRole('button', { name: 'Воспроизвести' });
      if (await play.isVisible()) await play.click();
    });
  }

  if (want('incident') || want('history')) {
    await api(page, 'POST', '/api/demo/stop');
    await api(page, 'POST', '/api/demo/sim', { speed: 1 });
  }
  await page.close();
}

const DISPATCHER = ['overview', 'flyover', 'building', 'analytics', 'journal', 'incident', 'history'];
await landingClips();
if (DISPATCHER.some(want)) await dispatcherClips();
await browser.close();
await writeFile(join(out, '.recorded'), new Date().toISOString());
