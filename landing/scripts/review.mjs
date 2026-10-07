// Screenshots of the landing for visual review: intro frames and scroll positions.
// Usage: node scripts/review.mjs [--url http://localhost:5174] [--out ../.review] [--width 1440]
//        [--intro 0.6,1.6,2.6,3.6,5] [--scroll 0,0.17,0.36] [--sections] [--query motion=0]
//        [--els '#sensors,#order']
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--'))
      acc.push([a.slice(2), all[i + 1]?.startsWith('--') ? 'true' : (all[i + 1] ?? 'true')]);
    return acc;
  }, []),
);
const url = args.url ?? 'http://localhost:5174';
const out = resolve(args.out ?? '../.review');
const width = Number(args.width ?? 1440);
const height = Number(args.height ?? Math.round(width * 0.5625));
const introTimes = (args.intro ?? '').split(',').filter(Boolean).map(Number);
const scrolls = (args.scroll ?? '').split(',').filter(Boolean).map(Number);
const query = args.query ? `?${args.query}` : '';

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'],
});
const page = await browser.newPage({ viewport: { width, height } });
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));

const t0 = Date.now();
await page.goto(url + query, { waitUntil: 'domcontentloaded' });
for (const t of introTimes) {
  const wait = t * 1000 - (Date.now() - t0);
  if (wait > 0) await page.waitForTimeout(wait);
  await page.screenshot({ path: `${out}/intro-${width}-${t}s.png` });
  console.log(`intro ${t}s`);
}
if (scrolls.length || args.sections || args.els)
  await page.waitForTimeout(Math.max(0, 6000 - (Date.now() - t0)));

for (const p of scrolls) {
  await page.evaluate((p) => {
    const world = document.getElementById('top');
    const dist = world.offsetHeight - window.innerHeight;
    window.scrollTo(0, world.offsetTop + dist * p);
  }, p);
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `${out}/scroll-${width}-${p}.png` });
  console.log(`scroll ${p}`);
}

if (args.sections) {
  const ids = await page.$$eval('main > section[id]', (els) =>
    els.map((e) => e.id).filter((id) => id !== 'top'),
  );
  for (const id of ids) {
    await page.evaluate((id) => document.getElementById(id).scrollIntoView(), id);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/section-${width}-${id}.png`, fullPage: false });
    console.log(`section ${id}`);
  }
}
if (args.els) {
  for (const sel of args.els.split(',')) {
    const el = page.locator(sel).first();
    await el.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1200);
    const name = sel.replace(/[^a-z0-9]+/gi, '_');
    await el.screenshot({ path: `${out}/el-${width}-${name}.png` });
    console.log(`element ${sel}`);
  }
}
await browser.close();
