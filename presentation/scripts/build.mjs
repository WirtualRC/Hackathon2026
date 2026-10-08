// Builds presentation/Ракурс.pptx from the clips in presentation/media (see record.mjs).
// pptxgenjs lays out the slides; a post-processing pass adds what it cannot write:
// Morph transitions, auto-playing / looping video, entrance animations and the theme colors.
// Usage: npm run build [-- --out other.pptx]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import pptxgen from 'pptxgenjs';

const ROOT = resolve(import.meta.dirname, '..');
const MEDIA = join(ROOT, 'media');
// `--out <file>` builds elsewhere, e.g. while the deck is open in PowerPoint (it locks the file).
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? resolve(process.argv[outArg + 1]) : join(ROOT, 'Ракурс.pptx');
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const ffprobe = process.env.FFPROBE ?? 'ffprobe';

// Landing design tokens (landing/src/styles/tokens.css).
const P = {
  concrete: 'EDF0F3',
  paper: 'FAFBFC',
  white: 'FFFFFF',
  ink: '13203B',
  inkSoft: '46526D',
  line: 'D3D8E0',
  marking: 'FFC21A',
  cobalt: '2647F0',
  alert: 'FF4A2B',
  dispatch: '0B0E14',
  raised: '141A24',
  dLine: '262C36',
  dText: 'E6EAF0',
  dMuted: '8A94A6',
  signal: '22B8CF',
};
const HEAD = 'Tektur';
const BODY = 'Golos Text';
const THEME = {
  name: 'Ракурс',
  colors: {
    dk1: P.ink,
    lt1: P.white,
    dk2: P.dispatch,
    lt2: P.concrete,
    accent1: P.cobalt,
    accent2: P.marking,
    accent3: P.alert,
    accent4: P.signal,
    accent5: P.inkSoft,
    accent6: P.dMuted,
    hlink: P.cobalt,
    folHlink: P.inkSoft,
  },
};

const W = 13.333;
const M = 0.6; // side margin
const CW = W - 2 * M; // content width

// ---------------------------------------------------------------- media helpers

const media = (name) => {
  const p = join(MEDIA, name);
  if (!existsSync(p)) throw new Error(`${p} is missing: run \`npm run record\` first`);
  return p;
};

function durationMs(file) {
  const s = execFileSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Math.round(Number(String(s).trim()) * 1000);
}

/** First frame of a clip (or a later one) as a PNG for the video cover; rebuilt every time, clips get re-recorded. */
function poster(clip, at = 0) {
  const dir = join(MEDIA, 'posters');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${clip.replace('.mp4', '')}-${at}.png`);
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-ss', String(at), '-i', media(clip)]
    .concat(['-frames:v', '1', '-vf', 'scale=1280:-1', file]));
  return file;
}
/** A full-resolution frame, optionally passed through an ffmpeg filter (e.g. crop). */
function still(clip, at, filter) {
  const dir = join(MEDIA, 'posters');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${clip.replace('.mp4', '')}-${at}-still.png`);
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-ss', String(at), '-i', media(clip), '-frames:v', '1']
    .concat(filter ? ['-vf', filter] : [], [file]));
  return file;
}
const b64 = (file) => `image/png;base64,${readFileSync(file).toString('base64')}`;

// ---------------------------------------------------------------- deck

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE';
pres.title = 'Ракурс — диспетчерская логистики предприятия';
pres.company = 'Ракурс';
pres.theme = { headFontFace: HEAD, bodyFontFace: BODY };

const footer = (dark) => [
  {
    text: {
      text: 'Ракурс',
      options: {
        x: M, y: 6.98, w: 2, h: 0.28, fontFace: HEAD, fontSize: 11, bold: true, margin: 0,
        color: dark ? P.dMuted : P.inkSoft,
      },
    },
  },
];
const titlePh = (dark) => ({
  placeholder: {
    options: {
      name: 'title',
      type: 'title',
      x: M,
      y: 0.42,
      w: CW,
      h: 0.85,
      fontFace: HEAD,
      fontSize: 36,
      bold: true,
      color: dark ? P.dText : P.ink,
      align: 'left',
      valign: 'middle',
      margin: 0,
    },
    text: '',
  },
});
const slideNumber = (dark) => ({
  x: W - M - 0.6,
  y: 6.98,
  w: 0.6,
  h: 0.28,
  fontFace: BODY,
  fontSize: 11,
  color: dark ? P.dMuted : P.inkSoft,
  align: 'right',
  margin: 0,
});

pres.defineSlideMaster({
  title: 'Светлый',
  background: { color: P.concrete },
  objects: [titlePh(false), ...footer(false)],
  slideNumber: slideNumber(false),
});
pres.defineSlideMaster({
  title: 'Тёмный',
  background: { color: P.dispatch },
  objects: [titlePh(true), ...footer(true)],
  slideNumber: slideNumber(true),
});
pres.defineSlideMaster({ title: 'Светлый пустой', background: { color: P.concrete }, objects: [] });

/** Per-slide extras for the post-processing pass, by slide number (1-based). */
const fx = [];
let current = null;

function slide(master, section, opts = {}) {
  if (section) pres.addSection({ title: section });
  const s = pres.addSlide({ masterName: master, sectionTitle: pres.sections.at(-1).title });
  current = { morph: opts.morph ?? true, video: null, steps: [] };
  fx.push(current);
  return s;
}

/** Entrance animation step: `names` appear together (or staggered), on click or automatically. */
function step(names, { click = false, effect = 'up', stagger = 0, delay = 0, dur = 600 } = {}) {
  current.steps.push({ names: [names].flat(), click, effect, stagger, delay, dur });
}

const shadow = () => ({ type: 'outer', color: P.ink, opacity: 0.14, blur: 14, offset: 4, angle: 90 });
const dShadow = () => ({ type: 'outer', color: '000000', opacity: 0.5, blur: 18, offset: 6, angle: 90 });

function text(s, str, o) {
  s.addText(str, { fontFace: BODY, margin: 0, isTextBox: true, valign: 'top', ...o });
}

function video(s, clip, o, { loop = false, at = 0 } = {}) {
  const file = media(clip);
  s.addMedia({ type: 'video', path: file, cover: b64(poster(clip, at)), ...o });
  current.video = { name: o.objectName, ms: durationMs(file), loop };
}

/** The landing logo (favicon.svg, 48-unit box) as native vector shapes. */
function logo(s, x, y, size, prefix = 'logo') {
  const k = size / 48;
  const poly = (pts, color, name) =>
    s.addShape(pres.shapes.CUSTOM_GEOMETRY, {
      x,
      y,
      w: size,
      h: size,
      fill: { color },
      line: { type: 'none' },
      points: [...pts.map(([px, py]) => ({ x: px * k, y: py * k })), { close: true }],
      objectName: `${prefix}-${name}`,
    });
  poly([[24, 6], [41.3, 16], [24, 26], [6.7, 16]], P.marking, 'top');
  poly([[6.7, 16], [24, 26], [24, 42], [6.7, 32]], P.cobalt, 'left');
  poly([[24, 26], [41.3, 16], [41.3, 32], [24, 42]], P.ink, 'right');
  s.addShape(pres.shapes.OVAL, {
    x: x + (24 - 2.6) * k,
    y: y + (16 - 2.6) * k,
    w: 5.2 * k,
    h: 5.2 * k,
    fill: { color: P.ink },
    line: { type: 'none' },
    objectName: `${prefix}-dot`,
  });
  return ['top', 'left', 'right', 'dot'].map((n) => `${prefix}-${n}`);
}

function pill(s, str, o) {
  const { fill, color, fontSize = 14, bold = true, name, ...pos } = o;
  s.addText(str, {
    shape: pres.shapes.ROUNDED_RECTANGLE,
    rectRadius: pos.h / 2,
    fill: { color: fill },
    line: { type: 'none' },
    color,
    fontFace: BODY,
    fontSize,
    bold,
    align: 'center',
    valign: 'middle',
    margin: 0,
    objectName: name,
    ...pos,
  });
}

// ================================================================ 1. Title: landing hero

{
  const s = slide('Светлый пустой', 'Открытие', { morph: false });
  video(s, 'landing-hero.mp4', { x: 0, y: 0, w: W, h: 7.5, objectName: 'hero-video' });
  s.addNotes(
    'Добрый день! Мы команда «Ракурса». Это диспетчерская логистики предприятия: склады, ' +
      'транспорт и люди на одном экране, на живой 3D-карте. Сейчас вы видите наш промо-сайт, ' +
      'к нему мы ещё вернёмся. [клик]',
  );
}

// ================================================================ 2. Problem

const windows = [
  { name: 'Камеры', x: 0.6, y: 1.55, w: 3.9, h: 2.35, rot: -2 },
  { name: 'СКУД', x: 4.75, y: 1.8, w: 3.9, h: 2.35, rot: 2 },
  { name: 'GPS-трекинг', x: 0.95, y: 4.25, w: 3.9, h: 2.3, rot: 1.5 },
  { name: 'Пожарная сигнализация', x: 5.05, y: 4.15, w: 3.75, h: 2.35, rot: -1.5 },
];
{
  const s = slide('Светлый', 'Проблема');
  s.addText('Картина собирается по кускам', { placeholder: 'title' });
  windows.forEach((win, i) => {
    const n = `w${i + 1}`;
    const { x, y, w, h, rot } = win;
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x, y, w, h, rotate: rot, rectRadius: 0.12,
      fill: { color: P.white }, line: { color: P.line, width: 0.75 }, shadow: shadow(),
      objectName: `!!win${i + 1}`,
    });
    const inner = [];
    // Title bar: three dots and the system name.
    [0, 1, 2].forEach((d) => {
      s.addShape(pres.shapes.OVAL, {
        x: x + 0.22 + d * 0.2, y: y + 0.2, w: 0.11, h: 0.11, rotate: rot,
        fill: { color: P.line }, line: { type: 'none' }, objectName: `${n}-dot${d}`,
      });
      inner.push(`${n}-dot${d}`);
    });
    text(s, win.name, {
      x: x + 0.9, y: y + 0.1, w: w - 1.1, h: 0.32, rotate: rot,
      fontSize: 14, bold: true, color: P.ink, objectName: `${n}-name`,
    });
    inner.push(`${n}-name`);
    const bx = x + 0.25;
    const by = y + 0.6;
    const bw = w - 0.5;
    const bh = h - 0.85;
    if (i === 0) {
      // Camera feeds: a 2×2 grid of dark tiles.
      for (let k = 0; k < 4; k++) {
        const nm = `${n}-feed${k}`;
        s.addShape(pres.shapes.RECTANGLE, {
          x: bx + (k % 2) * (bw / 2 + 0.03), y: by + Math.floor(k / 2) * (bh / 2 + 0.03),
          w: bw / 2 - 0.03, h: bh / 2 - 0.03, rotate: rot,
          fill: { color: k === 2 ? '2A3550' : '3A4766' }, line: { type: 'none' }, objectName: nm,
        });
        inner.push(nm);
      }
    } else if (i === 1) {
      // Access log: rows of entries.
      ['08:02 Иванов → Склад', '08:03 Петрова → Офис', '08:05 Отказ: карта 1187'].forEach((r, k) => {
        const nm = `${n}-row${k}`;
        text(s, r, {
          x: bx, y: by + k * 0.42, w: bw, h: 0.36, rotate: rot,
          fontSize: 14, color: k === 2 ? P.alert : P.inkSoft, objectName: nm,
        });
        inner.push(nm);
      });
    } else if (i === 2) {
      // A truck track: dots along a path.
      const pts = [[0, 0.9], [0.5, 0.7], [1.0, 0.75], [1.5, 0.45], [2.0, 0.5], [2.5, 0.2], [3.0, 0.25]];
      pts.forEach(([px, py], k) => {
        const nm = `${n}-pt${k}`;
        const big = k === pts.length - 1;
        s.addShape(pres.shapes.OVAL, {
          x: bx + px - (big ? 0.08 : 0.04), y: by + py - (big ? 0.08 : 0.04),
          w: big ? 0.16 : 0.08, h: big ? 0.16 : 0.08,
          fill: { color: big ? P.cobalt : '9AA8F8' }, line: { type: 'none' }, objectName: nm,
        });
        inner.push(nm);
      });
      text(s, 'TR-02 · 24 км/ч', {
        x: bx, y: by + 1.0, w: bw, h: 0.32, rotate: rot, fontSize: 14, color: P.inkSoft, objectName: `${n}-label`,
      });
      inner.push(`${n}-label`);
    } else {
      // Fire panel: an alarm lamp and the zone.
      s.addShape(pres.shapes.OVAL, {
        x: bx, y: by + 0.1, w: 0.42, h: 0.42, fill: { color: P.alert }, line: { type: 'none' }, objectName: `${n}-lamp`,
      });
      text(s, 'Зона 7: ДЫМ', {
        x: bx + 0.6, y: by + 0.12, w: bw - 0.6, h: 0.38, rotate: rot,
        fontSize: 16, bold: true, color: P.alert, objectName: `${n}-zone`,
      });
      text(s, 'Пульт на посту охраны', {
        x: bx, y: by + 0.75, w: bw, h: 0.34, rotate: rot, fontSize: 14, color: P.inkSoft, objectName: `${n}-note`,
      });
      inner.push(`${n}-lamp`, `${n}-zone`, `${n}-note`);
    }
    step([`!!win${i + 1}`, ...inner], { delay: i === 0 ? 300 : 0, stagger: 0 });
  });
  text(s, '9 мин', {
    x: 9.35, y: 2.2, w: 3.4, h: 1.3, fontFace: HEAD, fontSize: 80, bold: true, color: P.alert, objectName: 'stat',
  });
  text(s, 'уходит на реакцию, пока диспетчер переключается между окнами', {
    x: 9.4, y: 3.55, w: 3.3, h: 1.3, fontSize: 18, color: P.ink, objectName: 'stat-text',
  });
  text(s, 'Пример: распределительный центр, 40 000 м²', {
    x: 9.4, y: 4.95, w: 3.3, h: 0.6, fontSize: 12, color: P.inkSoft, objectName: 'stat-note',
  });
  // The figure is illustrative (landing «Примеры внедрения»), so it says so up front.
  pill(s, 'пример', { x: 9.4, y: 1.75, w: 1.25, h: 0.36, fill: P.marking, color: P.ink, fontSize: 13, name: 'stat-tag' });
  step(['stat-tag', 'stat', 'stat-text', 'stat-note'], { delay: 300 });
  s.addNotes(
    'Как это устроено сегодня на большинстве площадок. Камеры в одной программе, пропуска СКУД ' +
      'в другой, GPS транспорта в третьей, пожарная сигнализация на отдельном пульте. ' +
      'Диспетчер собирает картину по кускам, и пока он переключается между окнами, на реакцию ' +
      'уходят минуты. [клик]',
  );
}

// ================================================================ 3. Solution: one screen

// Zones of the dispatcher screen (overview.png, 1920×1080 px) placed over the screenshot.
const SHOT = { x: 1.47, y: 1.4, w: 10.4, h: 5.85 };
const px = (v) => (v * SHOT.w) / 1920;
const zone = (l, t, r, b) => ({ x: SHOT.x + px(l), y: SHOT.y + px(t), w: px(r - l), h: px(b - t) });
const zones = [
  { ...zone(340, 80, 1522, 942), label: 'Живая 3D-карта' }, // ← cameras
  { ...zone(12, 80, 332, 1068), label: 'Сводка' }, // ← access control
  { ...zone(345, 950, 1515, 1066), label: 'Шкала времени' }, // ← GPS
  { ...zone(1530, 80, 1908, 1068), label: 'Инциденты' }, // ← fire panel
];
{
  const s = slide('Тёмный', 'Продукт');
  s.addText('Всё на одном экране', { placeholder: 'title' });
  s.addImage({ path: media('overview.png'), ...SHOT, objectName: '!!screen' });
  zones.forEach((z, i) => {
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x: z.x, y: z.y, w: z.w, h: z.h, rectRadius: 0.06,
      fill: { color: P.white, transparency: 100 }, line: { color: P.signal, width: 2.25 },
      objectName: `!!win${i + 1}`,
    });
    const lw = 0.36 + z.label.length * 0.13;
    pill(s, z.label, {
      x: z.x + 0.12, y: z.y + (i === 2 ? (z.h - 0.36) / 2 : 0.12), w: lw, h: 0.36,
      fill: P.signal, color: P.dispatch, fontSize: 14, name: `zone-label${i + 1}`,
    });
  });
  step(['zone-label2', 'zone-label1', 'zone-label4', 'zone-label3'], {
    delay: 200,
    stagger: 450,
    effect: 'fade',
  });
  s.addNotes(
    '«Ракурс» сводит всё это в один экран. Слева сводка смены: люди, транспорт, заполненность ' +
      'складов. В центре живая 3D-модель предприятия. Справа лента инцидентов. Внизу шкала ' +
      'времени, по которой можно отмотать назад. [клик]',
  );
}

// ================================================================ 4. Live map

function facts(s, items, x, y, w, rowH, prefix) {
  items.forEach(([head, body], i) => {
    text(s, head, {
      x, y: y + i * rowH, w, h: 0.45, fontFace: HEAD, fontSize: 22, bold: true, color: P.signal,
      objectName: `${prefix}${i}-h`,
    });
    text(s, body, {
      x, y: y + i * rowH + 0.5, w, h: rowH - 0.6, fontSize: 16, color: P.dText, objectName: `${prefix}${i}-t`,
    });
  });
  return items.map((_, i) => [`${prefix}${i}-h`, `${prefix}${i}-t`]);
}

{
  const s = slide('Тёмный');
  s.addText('Транспорт в реальном времени', { placeholder: 'title' });
  video(s, 'flyover.mp4', { x: M, y: 1.45, w: 8.9, h: 5.006, objectName: '!!screen' });
  const rows = facts(s, [
    ['1 секунда', 'Так часто обновляются датчики и транспорт'],
    ['КПП', 'Номера машин распознаются автоматически'],
    ['Скорость', 'Превышение сразу попадает в ленту'],
  ], 9.85, 1.55, 2.88, 1.7, 'live');
  rows.forEach((r) => step(r, { delay: 250, effect: 'up' }));
  s.addNotes(
    'Карта живая: данные с датчиков и транспорта приходят раз в секунду. Каждый грузовик, ' +
      'погрузчик и электрокар на своём месте. Номера на КПП распознаются автоматически, ' +
      'превышение скорости сразу попадает в ленту. Всё это работает в браузере, на обычном ' +
      'сервере предприятия. [клик]',
  );
}

// ================================================================ 5. Inside buildings

{
  const s = slide('Тёмный');
  s.addText('Внутри зданий', { placeholder: 'title' });
  text(s, 'Любое здание раскрывается по этажам. Видно помещения, людей по данным СКУД и каждый датчик внутри.', {
    x: M, y: 1.55, w: 3.55, h: 1.9, fontSize: 18, color: P.dText, objectName: 'bld-text',
  });
  ['Этажи и помещения', 'Люди по данным СКУД', 'Датчики в каждой комнате'].forEach((c, i) => {
    s.addText(c, {
      shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.08,
      x: M, y: 3.75 + i * 0.68, w: 3.4, h: 0.52,
      fill: { color: P.raised }, line: { color: P.signal, width: 1 },
      fontFace: BODY, fontSize: 15, color: P.dText, margin: [14, 0, 0, 0], valign: 'middle',
      objectName: `bld-chip${i}`,
    });
  });
  video(s, 'building.mp4', { x: 4.55, y: 1.45, w: 8.18, h: 4.601, objectName: '!!screen' });
  step(['bld-text'], { delay: 200 });
  step(['bld-chip0', 'bld-chip1', 'bld-chip2'], { stagger: 200 });
  s.addNotes(
    'Любое здание раскрывается по этажам. Выбираем цех, камера подлетает, крыша исчезает, ' +
      'и видны помещения, люди по данным СКУД и каждый датчик внутри. Переключаем этажи. [клик]',
  );
}

// ================================================================ 6. Incident

/**
 * A phone with a messenger notification about the incident. Not a copy of any app: a dark
 * phone, a lock-screen clock and a light notification card with two action buttons.
 * Returns the shape names so the parts can be animated together.
 */
function phone(s, x, y, k = 1) {
  const u = (v) => v * k; // every size scales with the phone
  const pt = (v) => Math.round(v * k * 2) / 2;
  const w = u(2.6);
  const h = u(4.8);
  const names = [];
  const add = (type, o, name) => {
    s.addShape(type, { line: { type: 'none' }, ...o, objectName: name });
    names.push(name);
  };
  const label = (str, o, name) => {
    text(s, str, { ...o, objectName: name });
    names.push(name);
  };
  add(pres.shapes.ROUNDED_RECTANGLE, {
    x, y, w, h, rectRadius: u(0.32), fill: { color: '1B2130' }, line: { color: '3A4458', width: 1.5 }, shadow: dShadow(),
  }, 'ph-body');
  const sx = x + u(0.1);
  const sy = y + u(0.1);
  const sw = w - u(0.2);
  add(pres.shapes.ROUNDED_RECTANGLE, { x: sx, y: sy, w: sw, h: h - u(0.2), rectRadius: u(0.24), fill: { color: '22305A' } }, 'ph-screen');
  add(pres.shapes.ROUNDED_RECTANGLE, {
    x: x + w / 2 - u(0.35), y: sy + u(0.1), w: u(0.7), h: u(0.16), rectRadius: u(0.08), fill: { color: '0B0E14' },
  }, 'ph-notch');
  label('08:14', {
    x: sx, y: sy + u(0.45), w: sw, h: u(0.6), fontFace: HEAD, fontSize: pt(30), bold: true, color: P.white, align: 'center',
  }, 'ph-clock');
  label('пятница, 9 октября', {
    x: sx, y: sy + u(1.02), w: sw, h: u(0.26), fontSize: pt(10), color: 'C9D0DC', align: 'center',
  }, 'ph-date');
  // Notification card.
  const cx = sx + u(0.1);
  const cy = sy + u(1.5);
  const cw = sw - u(0.2);
  add(pres.shapes.ROUNDED_RECTANGLE, { x: cx, y: cy, w: cw, h: u(1.86), rectRadius: u(0.14), fill: { color: 'F2F4F7' } }, 'ph-card');
  add(pres.shapes.OVAL, { x: cx + u(0.12), y: cy + u(0.12), w: u(0.3), h: u(0.3), fill: { color: '2AABEE' } }, 'ph-icon');
  // A paper plane in the icon: the generic "messenger" sign.
  const a = u(0.3);
  s.addShape(pres.shapes.CUSTOM_GEOMETRY, {
    x: cx + u(0.19), y: cy + u(0.2), w: a * 0.55, h: a * 0.5, fill: { color: P.white }, line: { type: 'none' },
    points: [
      { x: 0, y: a * 0.22 }, { x: a * 0.55, y: 0 }, { x: a * 0.42, y: a * 0.5 }, { x: a * 0.24, y: a * 0.3 }, { close: true },
    ],
    objectName: 'ph-plane',
  });
  names.push('ph-plane');
  label('Ракурс · бот', {
    x: cx + u(0.5), y: cy + u(0.13), w: u(1.0), h: u(0.28), fontSize: pt(10), bold: true, color: P.ink, valign: 'middle',
  }, 'ph-app');
  label('сейчас', {
    x: cx + cw - u(0.6), y: cy + u(0.13), w: u(0.5), h: u(0.28), fontSize: pt(9), color: P.inkSoft, align: 'right', valign: 'middle',
  }, 'ph-now');
  label('Критический инцидент', {
    x: cx + u(0.12), y: cy + u(0.5), w: cw - u(0.24), h: u(0.26), fontSize: pt(11), bold: true, color: P.alert,
  }, 'ph-title');
  label('Пожар: WH-1, Проезд' + String.fromCharCode(10) + 'Склад готовой продукции', {
    x: cx + u(0.12), y: cy + u(0.8), w: cw - u(0.24), h: u(0.5), fontSize: pt(10), color: P.ink,
  }, 'ph-text');
  [['Принять', 0], ['Закрыть', 1]].forEach(([str, i]) => {
    const bw = (cw - u(0.34)) / 2;
    s.addText(str, {
      shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: u(0.06),
      x: cx + u(0.12) + i * (bw + u(0.1)), y: cy + u(1.42), w: bw, h: u(0.3), fill: { color: 'DDE3EC' }, line: { type: 'none' },
      fontFace: BODY, fontSize: pt(10), bold: true, color: P.cobalt, align: 'center', valign: 'middle', margin: 0,
      objectName: `ph-btn${i}`,
    });
    names.push(`ph-btn${i}`);
  });
  add(pres.shapes.ROUNDED_RECTANGLE, {
    x: x + w / 2 - u(0.45), y: y + h - u(0.24), w: u(0.9), h: u(0.05), rectRadius: u(0.025), fill: { color: 'C9D0DC' },
  }, 'ph-home');
  return names;
}

const timeline = [
  ['08:14:05', 'Дымовой датчик в помещении 2.14 показывает 0,74, выше порога', P.alert],
  ['08:14:06', 'Критический инцидент на пульте и в Telegram, камера летит к складу', P.alert],
  ['08:14:31', 'Диспетчер принимает инцидент в работу и назначает ответственного', P.marking],
  ['08:15:40', 'Охрана на месте: «Задымление от погрузчика, очаг потушен»', P.signal],
  ['08:21:12', 'Инцидент закрыт. Хронология сохранена в истории', P.signal],
];
{
  const s = slide('Тёмный');
  s.addText('Одна минута инцидента', { placeholder: 'title' });
  video(s, 'incident.mp4', { x: M, y: 1.45, w: 7.0, h: 3.938, objectName: '!!screen' });
  text(s, '9 → 3 мин', {
    x: M, y: 5.65, w: 3.6, h: 0.8, fontFace: HEAD, fontSize: 40, bold: true, color: P.signal, objectName: 'inc-stat',
  });
  text(s, 'время реакции на инцидент после внедрения (пример РЦ, 40 000 м²)', {
    x: 4.3, y: 5.7, w: 3.3, h: 0.8, fontSize: 14, color: P.dMuted, objectName: 'inc-stat-text',
  });
  const tx = 8.05;
  s.addShape(pres.shapes.LINE, {
    x: tx + 0.09, y: 1.7, w: 0, h: 4.25, line: { color: P.dLine, width: 2 }, objectName: 'tl-line',
  });
  timeline.forEach(([time, body, color], i) => {
    const y = 1.5 + i * 1.04;
    s.addShape(pres.shapes.OVAL, {
      x: tx, y: y + 0.08, w: 0.18, h: 0.18, fill: { color }, line: { color: P.dispatch, width: 2 },
      objectName: `tl${i}-dot`,
    });
    text(s, time, {
      x: tx + 0.4, y, w: 2, h: 0.34, fontFace: HEAD, fontSize: 17, bold: true, color, objectName: `tl${i}-time`,
    });
    text(s, body, {
      x: tx + 0.4, y: y + 0.36, w: W - M - tx - 0.4, h: 0.62, fontSize: 15, color: P.dText, objectName: `tl${i}-text`,
    });
  });
  // Bottom-right corner, below the first two timeline entries (the later ones appear after it leaves).
  const PHONE_K = 0.8;
  const phoneParts = phone(s, W - 0.45 - 2.6 * PHONE_K, 3.6, PHONE_K);
  step(['tl-line'], { effect: 'fade', delay: 300 });
  timeline.forEach((_, i) => {
    step([`tl${i}-dot`, `tl${i}-time`, `tl${i}-text`], { click: true });
    // The incident also reaches the duty officer's phone; it slides away once it is accepted.
    if (i === 1) step(phoneParts, { effect: 'rise', delay: 250, dur: 700 });
    if (i === 2) step(phoneParts, { effect: 'out', dur: 500 });
  });
  step(['inc-stat', 'inc-stat-text'], { click: true });
  s.addNotes(
    'Главное — инциденты. Запускаем сценарий: задымление на складе. [клик] Датчик дыма ' +
      'показывает значение выше порога. [клик] Через секунду на пульте критический инцидент, ' +
      'звучит сигнал, камера сама летит к складу, а дежурному приходит сообщение в Telegram ' +
      'с кнопками «Принять» и «Закрыть». [клик] Диспетчер принимает инцидент в работу. ' +
      '[клик] Охрана на месте, в карточке комментарий. [клик] Инцидент закрыт, хронология ' +
      'сохранена. [клик] 14 правил проверяют поток каждую секунду, повторные срабатывания ' +
      'обновляют открытый инцидент, а не плодят дубликаты. В примере распределительного центра ' +
      'время реакции сократилось с 9 до 3 минут. [клик]',
  );
}

// ================================================================ 7. History

{
  const s = slide('Тёмный');
  s.addText('История с перемоткой', { placeholder: 'title' });
  video(s, 'history.mp4', { x: M, y: 1.45, w: 9.24, h: 5.198, objectName: '!!screen' }, { loop: true });
  text(s, '×60', {
    x: 10.2, y: 1.5, w: 2.53, h: 1.2, fontFace: HEAD, fontSize: 72, bold: true, color: P.marking, objectName: 'his-speed',
  });
  text(s, '20 минут смены за 20 секунд', {
    x: 10.2, y: 2.75, w: 2.53, h: 0.9, fontSize: 16, color: P.dText, objectName: 'his-speed-t',
  });
  text(s, 'Следы показывают, где ездил транспорт. Так же можно отмотать ночь и посмотреть, кто входил в помещения.', {
    x: 10.2, y: 4.0, w: 2.53, h: 2.4, fontSize: 16, color: P.dMuted, objectName: 'his-text',
  });
  step(['his-speed', 'his-speed-t'], { delay: 300 });
  step(['his-text'], { delay: 200 });
  s.addNotes(
    'А что было раньше? Отматываем шкалу на 20 минут назад и включаем воспроизведение ×60: ' +
      'двадцать минут смены за двадцать секунд. Следы показывают, где ездил транспорт; так же ' +
      'видно, кто где находился и что показывали датчики. Так разбирают ночные происшествия. [клик]',
  );
}

// ================================================================ 8. Analytics → journal (Morph)

const AN_BIG = { x: M, y: 1.45, w: 8.4, h: 4.725 };
const AN_SMALL = { x: M, y: 1.45, w: 5.6, h: 3.15 };
const JR = { x: 4.73, y: 2.0, w: 8.0, h: 4.5 };
{
  const s = slide('Тёмный');
  s.addText('Аналитика по сменам', { placeholder: 'title' });
  s.addImage({ path: media('analytics.png'), ...AN_BIG, objectName: '!!analytics', shadow: dShadow() });
  s.addImage({ path: media('journal.png'), ...JR, x: W + 0.3, objectName: '!!journal' });
  const rows = facts(s, [
    ['Реакция', 'Среднее время реакции на инциденты'],
    ['Склады', 'Заполненность по времени'],
    ['Энергия', 'Потребление по типам зданий'],
  ], 9.4, 1.55, 3.33, 1.45, 'an');
  rows.forEach((r) => step(r, { delay: 200 }));
  s.addNotes(
    'Для руководства есть аналитика за час, смену или сутки: время реакции на инциденты, ' +
      'заполненность складов, энергопотребление по зданиям. [клик]',
  );
}
{
  const s = slide('Тёмный');
  s.addText('Журнал инцидентов', { placeholder: 'title' });
  s.addImage({ path: media('analytics.png'), ...AN_SMALL, objectName: '!!analytics', transparency: 45 });
  s.addImage({ path: media('journal.png'), ...JR, objectName: '!!journal', shadow: dShadow() });
  text(s, 'Фильтры по статусу, типу и важности', {
    x: M, y: 4.95, w: 3.9, h: 0.75, fontSize: 18, color: P.dText, objectName: 'jr-text',
  });
  [['Новый', P.alert], ['В работе', P.marking], ['Закрыт', P.signal]].forEach(([label, color], i) => {
    pill(s, label, {
      x: M + i * 1.6, y: 5.85, w: 1.45, h: 0.42, fill: P.raised, color, fontSize: 14, name: `jr-st${i}`,
    });
  });
  step(['jr-text'], { delay: 600 });
  step(['jr-st0', 'jr-st1', 'jr-st2'], { stagger: 180 });
  s.addNotes(
    'И журнал всех инцидентов с фильтрами по статусу, типу и важности. Права трёх ролей ' +
      '(администратор, диспетчер, охрана) проверяются на сервере. [клик]',
  );
}

// ================================================================ 9. Sensors

const sensors = [
  ['GPS и телеметрия', 'Координаты, скорость, заряд или топливо', 'FL-07: 9 км/ч'],
  ['СКУД', 'Проходы по картам, отказы в доступе', 'Иванов → Офис'],
  ['Климат', 'Температура и влажность', 'Камера: +4,1 °C'],
  ['Заполненность', 'Занятость стеллажей и зон хранения', 'Стеллаж B: 87 %'],
  ['Дым и пожар', 'Дым и температура, тревога выше порога', 'Дым: 0,02, норма'],
  ['КПП и номера', 'Въезд, выезд, номер и пропуск', 'А 417 КМ 50'],
  ['Ворота доков', 'Открыты или закрыты, сколько времени', 'Док 3: 12 мин'],
  ['Счётчики энергии', 'Мощность и расход по зданиям', 'Склад: 86 кВт'],
];
const BROWSER = { x: 4.55, y: 1.45, w: 8.18, h: 5.0 };
{
  const s = slide('Светлый', 'Готовность к рынку');
  s.addText('8 типов датчиков', { placeholder: 'title' });
  const tw = (CW - 3 * 0.3) / 4;
  sensors.forEach(([name, body, sample], i) => {
    const x = M + (i % 4) * (tw + 0.3);
    const y = 1.45 + Math.floor(i / 4) * 2.2;
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x, y, w: tw, h: 2.0, rectRadius: 0.1, fill: { color: P.white }, line: { type: 'none' },
      shadow: shadow(), objectName: `sn${i}-card`,
    });
    text(s, name, {
      x: x + 0.22, y: y + 0.2, w: tw - 0.44, h: 0.4, fontFace: HEAD, fontSize: 17, bold: true,
      color: P.ink, valign: 'top', objectName: `sn${i}-name`,
    });
    text(s, body, {
      x: x + 0.22, y: y + 0.68, w: tw - 0.44, h: 0.62, fontSize: 14, color: P.inkSoft, objectName: `sn${i}-body`,
    });
    text(s, sample, {
      x: x + 0.22, y: y + 1.48, w: tw - 0.44, h: 0.32, fontSize: 15, bold: true, color: P.cobalt,
      objectName: `sn${i}-sample`,
    });
  });
  step(sensors.map((_, i) => [`sn${i}-card`, `sn${i}-name`, `sn${i}-body`, `sn${i}-sample`]).flat(), {
    delay: 200,
  });
  [
    ['1 с', 'обновление данных'],
    ['14', 'правил инцидентов из коробки'],
    ['MQTT · Modbus · OPC UA · REST', 'протоколы подключения'],
  ].forEach(([v, t], i) => {
    const x = M + [0, 2.7, 6.3][i];
    const w = [2.5, 3.4, 5.8][i];
    text(s, v, {
      x, y: 5.95, w, h: 0.55, fontFace: HEAD, fontSize: 26, bold: true, color: P.cobalt,
      objectName: `sf${i}-v`,
    });
    text(s, t, { x, y: 6.48, w, h: 0.32, fontSize: 14, color: P.inkSoft, objectName: `sf${i}-t` });
  });
  step(['sf0-v', 'sf0-t', 'sf1-v', 'sf1-t', 'sf2-v', 'sf2-t'], { delay: 100 });
  s.addNotes(
    'Подключаем восемь типов датчиков: от GPS и СКУД до пожарных датчиков и счётчиков ' +
      'энергии. В демо поток генерирует встроенный симулятор. Он общается с остальной системой ' +
      'через ту же внутреннюю шину, что и будущие адаптеры MQTT, Modbus, OPC UA и REST, ' +
      'поэтому реальные датчики подключаются без переделки системы. [клик]',
  );
}

// ================================================================ 10. Payback

// Estimate for the distribution-centre case used across the deck. Inputs with a source are
// marked ¹²³ (the sources line on the slide); the rest are the team's assumptions.
const ROI_IN = {
  trucks: 30, // per day
  idleCut: 0.25, // hours of dock idle saved per truck
  idleRate: 1000, // ₽/h ¹ (259-ФЗ art. 35: 1–5 % of the freight charge per hour)
  guardPay: 63000, // ₽/month ², median; a 24/7 post takes 4 shifts
  energyBill: 8.5, // million ₽ a year (assumption for a 40 000 m² site)
  energyCut: 0.09, // ³ LBNL 2020: median 9 % for monitoring-based commissioning
};
const ROI = {
  setup: 4.5, // million ₽: survey, sensors, digital twin, training (assumption)
  yearly: 1.2, // million ₽ a year: «Предприятие» subscription and support (assumption)
  savings: [
    ['Простой у доков', 'Минус 15 минут на машину, 30 машин в сутки, 1 000 ₽/ч ¹',
      (ROI_IN.trucks * 365 * ROI_IN.idleCut * ROI_IN.idleRate) / 1e6],
    ['Охрана', 'Пульт вместо поста 24/7: 4 ставки по 63 000 ₽ ²', (4 * ROI_IN.guardPay * 12) / 1e6],
    ['Потери от инцидентов', 'Дым и перегрев холодильных камер видны сразу (оценка)', 1.0],
    ['Энергия', 'Минус 9 % расхода при мониторинге по зданиям ³', ROI_IN.energyBill * ROI_IN.energyCut],
    ['Нарушения на территории', 'Меньше превышений скорости и ДТП с техникой (оценка)', 0.5],
  ].map(([k, how, v]) => [k, how, Math.round(v * 10) / 10]),
  sources:
    '¹ 259-ФЗ «Устав автомобильного транспорта», ст. 35: штраф 1–5 % провозной платы за час простоя; ' +
    'пример расчёта 800–1 000 ₽/ч — parkmon.ru/blog/prostoy-na-pogruzke. ' +
    '² Медианная зарплата охранника в вакансиях — russia.gorodrabot.ru/salaries/ohrannik. ' +
    '³ Lawrence Berkeley National Laboratory, «Building Commissioning Costs and Benefits», 2020: ' +
    'медиана −9 % энергии при мониторинге с подучётом. Без пометок — оценки команды.',
};
const mln = (v) => `${v.toFixed(1).replace('.', ',')} млн ₽`;
{
  const saved = ROI.savings.reduce((a, [, , v]) => a + v, 0);
  const payback = Math.ceil((ROI.setup / (saved - ROI.yearly)) * 12);
  const net3 = 3 * (saved - ROI.yearly) - ROI.setup;
  const s = slide('Светлый');
  s.addText(`Окупаемость за ${payback} месяцев`, { placeholder: 'title' });

  // Cell margins in points (pptxgenjs reads values below 1 as inches).
  const cell = (t, o = {}) => ({ text: t, options: { valign: 'middle', margin: [4, 10, 4, 10], ...o } });
  const head = { bold: true, color: P.white, fill: { color: P.ink } };
  const rows = [
    [cell('Статья', head), cell('Как получается', head), cell('В год', { ...head, align: 'right' })],
    ...ROI.savings.map(([k, how, v], i) => {
      const fill = { color: i % 2 ? P.paper : P.white };
      return [
        cell(k, { bold: true, color: P.ink, fill }),
        cell(how, { color: P.inkSoft, fill }),
        cell(mln(v), { bold: true, color: P.ink, align: 'right', fill }),
      ];
    }),
    [
      cell('Экономия в год', { bold: true, color: P.white, fill: { color: P.cobalt } }),
      cell('', { fill: { color: P.cobalt } }),
      cell(mln(saved), { bold: true, color: P.white, align: 'right', fill: { color: P.cobalt } }),
    ],
  ];
  s.addTable(rows, {
    x: M, y: 1.45, w: 8.1, colW: [2.45, 4.0, 1.65], rowH: 0.6, fontFace: BODY, fontSize: 14,
    border: { type: 'solid', pt: 0.75, color: P.line }, objectName: 'roi-table',
  });

  const kpis = [
    [`${payback} мес`, 'срок окупаемости', P.cobalt],
    [mln(net3), 'чистый эффект за 3 года', P.ink],
    [mln(ROI.setup), `внедрение и ${mln(ROI.yearly)} в год`, P.inkSoft],
  ];
  const kx = 9.15;
  const kw = W - M - kx;
  kpis.forEach(([v, t, color], i) => {
    const y = 1.45 + i * 1.43;
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x: kx, y, w: kw, h: 1.3, rectRadius: 0.1, fill: { color: P.white }, line: { type: 'none' }, shadow: shadow(),
      objectName: `roi${i}-card`,
    });
    text(s, v, {
      x: kx + 0.25, y: y + 0.15, w: kw - 0.5, h: 0.6, fontFace: HEAD, fontSize: i ? 26 : 34, bold: true, color,
      valign: 'middle', objectName: `roi${i}-v`,
    });
    text(s, t, { x: kx + 0.25, y: y + 0.78, w: kw - 0.5, h: 0.42, fontSize: 14, color: P.inkSoft, objectName: `roi${i}-t` });
  });
  text(s, 'Пример: РЦ 40 000 м², 30 машин в сутки, энергия 8,5 млн ₽ в год, тариф «Предприятие». Для вашего объекта считаем после обследования.', {
    x: M, y: 5.82, w: CW, h: 0.3, fontSize: 11, color: P.inkSoft, objectName: 'roi-note',
  });
  text(s, ROI.sources, {
    x: M, y: 6.16, w: CW, h: 0.7, fontSize: 9, color: P.inkSoft, objectName: 'roi-sources',
  });
  step(['roi-table'], { effect: 'fade', delay: 300, dur: 700 });
  step([0, 1, 2].flatMap((i) => [`roi${i}-card`, `roi${i}-v`, `roi${i}-t`]), { delay: 100 });
  step(['roi-note', 'roi-sources'], { effect: 'fade' });
  // Parked off-slide: Morph slides the browser frame in on the next slide.
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    ...BROWSER, x: W + 0.4, rectRadius: 0.1, fill: { color: P.white }, line: { type: 'none' }, objectName: '!!browser',
  });
  s.addNotes(
    `Сколько это стоит заказчику и когда окупается. Пример — распределительный центр на ` +
      `40 тысяч квадратных метров, 30 машин в сутки. Внедрение около ${String(ROI.setup).replace('.', ',')} млн рублей, ` +
      `подписка ${String(ROI.yearly).replace('.', ',')} млн в год. Основная экономия — меньше простоя машин у доков, ` +
      'пульт вместо круглосуточного обхода, меньше потерь от инцидентов. Итого около ' +
      `${saved.toFixed(1).replace('.', ',')} млн рублей в год, система окупается примерно за ${payback} месяцев. ` +
      'Для конкретного объекта считаем после обследования. [клик]',
  );
}

// ================================================================ 11. Landing showcase

{
  const s = slide('Светлый');
  s.addText('Промо-сайт для заказчиков', { placeholder: 'title' });
  text(s, 'Продукт упакован для продаж. Та же 3D-модель предприятия рассказывает историю при прокрутке страницы.', {
    x: M, y: 1.55, w: 3.6, h: 2.0, fontSize: 18, color: P.ink, objectName: 'ld-text',
  });
  ['3D-история при прокрутке', 'Живые экраны и датчики', 'Тарифы и форма заявки'].forEach((c, i) => {
    s.addText(c, {
      shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.08,
      x: M, y: 3.75 + i * 0.68, w: 3.5, h: 0.52, fill: { color: P.white }, line: { type: 'none' },
      fontFace: BODY, fontSize: 15, color: P.ink, margin: [14, 0, 0, 0], valign: 'middle',
      objectName: `ld-chip${i}`,
    });
  });
  text(s, 'Без CDN и внешних шрифтов: открывается офлайн', {
    x: M, y: 5.9, w: 3.6, h: 0.6, fontSize: 14, color: P.inkSoft, objectName: 'ld-note',
  });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    ...BROWSER, rectRadius: 0.1, fill: { color: P.white }, line: { type: 'none' }, shadow: shadow(),
    objectName: '!!browser',
  });
  const bx = BROWSER.x;
  const by = BROWSER.y;
  [P.alert, P.marking, '3CC47C'].forEach((c, d) => {
    s.addShape(pres.shapes.OVAL, {
      x: bx + 0.2 + d * 0.2, y: by + 0.14, w: 0.12, h: 0.12, fill: { color: c }, line: { type: 'none' },
      objectName: `br-dot${d}`,
    });
  });
  pill(s, 'rakurs.example', {
    x: bx + 2.9, y: by + 0.07, w: 2.4, h: 0.26, fill: P.concrete, color: P.inkSoft, fontSize: 11, bold: false,
    name: 'br-url',
  });
  video(s, 'landing-tour.mp4', { x: bx, y: by + 0.4, w: BROWSER.w, h: BROWSER.h - 0.4, objectName: 'ld-video' });
  step(['ld-text'], { delay: 300 });
  step(['ld-chip0', 'ld-chip1', 'ld-chip2'], { stagger: 200 });
  step(['ld-note'], {});
  s.addNotes(
    'Мы думали не только о коде, но и о том, как это продавать. Это промо-сайт «Ракурса» для ' +
      'заказчиков. Та же 3D-модель предприятия рассказывает историю продукта при прокрутке: ' +
      'транспорт, здания по этажам, инциденты, время идёт назад. Дальше живые экраны, датчики, ' +
      'тарифы и форма заявки. Сайт, как и диспетчерская, работает без интернета. [клик]',
  );
}

// ================================================================ 11. Rollout

const rollout = [
  ['Обследование объекта', 'Снимаем генплан и список уже установленных датчиков', '1–2 недели'],
  ['Монтаж и подключение', 'Ставим недостающие датчики, подключаем СКУД, камеры и транспорт', '2–4 недели'],
  ['Цифровой двойник', '3D-модель по генплану: здания, этажи, помещения, дороги', '1–2 недели'],
  ['Запуск и обучение', 'Правила инцидентов под ваш регламент, обучение диспетчеров', '1 неделя'],
];
const CARD_W = (CW - 3 * 0.31) / 4;
{
  const s = slide('Светлый');
  s.addText('Запуск за 5–8 недель', { placeholder: 'title' });
  s.addShape(pres.shapes.LINE, {
    x: M + 0.18, y: 2.0, w: CW - 0.36, h: 0, line: { color: P.cobalt, width: 3 }, objectName: 'ro-line',
  });
  step(['ro-line'], { effect: 'wipe', delay: 300, dur: 900 });
  rollout.forEach(([title, body, time], i) => {
    const x = M + i * (CARD_W + 0.31);
    s.addText(String(i + 1), {
      shape: pres.shapes.OVAL, x, y: 1.8, w: 0.4, h: 0.4, fill: { color: P.cobalt }, line: { color: P.concrete, width: 3 },
      fontFace: HEAD, fontSize: 15, bold: true, color: P.white, align: 'center', valign: 'middle', margin: 0,
      objectName: `ro${i}-num`,
    });
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x, y: 2.5, w: CARD_W, h: 3.0, rectRadius: 0.1, fill: { color: P.white }, line: { type: 'none' },
      shadow: shadow(), objectName: `!!c${i + 1}`,
    });
    pill(s, time, {
      x: x + 0.22, y: 2.75, w: 1.35, h: 0.34, fill: P.marking, color: P.ink, fontSize: 13, name: `ro${i}-time`,
    });
    text(s, title, {
      x: x + 0.22, y: 3.25, w: CARD_W - 0.44, h: 0.8, fontFace: HEAD, fontSize: 19, bold: true, color: P.ink,
      objectName: `ro${i}-title`,
    });
    text(s, body, {
      x: x + 0.22, y: 4.1, w: CARD_W - 0.44, h: 1.25, fontSize: 14, color: P.inkSoft, objectName: `ro${i}-body`,
    });
    step([`ro${i}-num`, `!!c${i + 1}`, `ro${i}-time`, `ro${i}-title`, `ro${i}-body`], { delay: i ? 0 : 200 });
  });
  s.addText(
    [
      { text: 'Свой сервер в вашей сети. ', options: { bold: true, color: P.white } },
      { text: 'Без облака и без интернета: модели, карты и шрифты хранятся у вас.', options: { color: 'C9D0DC' } },
    ],
    {
      shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.1, x: M, y: 5.85, w: CW, h: 0.8,
      fill: { color: P.ink }, line: { type: 'none' }, fontFace: BODY, fontSize: 17, valign: 'middle',
      margin: [22, 0, 0, 0], objectName: 'ro-offline',
    },
  );
  step(['ro-offline'], { delay: 100 });
  s.addNotes(
    'Внедрение занимает пять–восемь недель: обследуем объект, ставим недостающие датчики, ' +
      'строим цифровой двойник по генплану и обучаем диспетчеров. Система ставится на сервер ' +
      'заказчика и работает без облака и интернета. [клик]',
  );
}

// ================================================================ 12. Pricing

const plans = [
  {
    name: 'Объект', for: 'Один склад или небольшая площадка',
    rows: [['Масштаб', 'До 5 зданий и 50 датчиков'], ['Инциденты', 'Базовые правила'], ['История', '7 дней'], ['Аналитика', '—'], ['Поддержка', 'В рабочие часы']],
  },
  {
    name: 'Предприятие', for: 'Несколько корпусов и свой транспорт', featured: true,
    rows: [['Масштаб', 'До 30 зданий и 500 датчиков'], ['Инциденты', 'Все правила и свои пороги'], ['История', '90 дней'], ['Аналитика', 'Есть'], ['Поддержка', '24/7, ответ за 1 час']],
  },
  {
    name: 'Холдинг', for: 'Несколько площадок под одним управлением',
    rows: [['Масштаб', 'Без ограничений'], ['Инциденты', 'Свои правила и сценарии'], ['История', 'По договору'], ['Аналитика', 'Сводная по площадкам'], ['Поддержка', 'Выделенный инженер']],
  },
];
{
  const s = slide('Светлый');
  s.addText('Тарифы', { placeholder: 'title' });
  text(s, 'Стоимость — после короткого созвона', {
    x: 7.2, y: 0.62, w: W - M - 7.2, h: 0.45, fontSize: 16, color: P.inkSoft, align: 'right', valign: 'middle',
    objectName: 'pr-note',
  });
  const cw = (CW - 2 * 0.35) / 3;
  plans.forEach((pl, i) => {
    const x = M + i * (cw + 0.35);
    const f = pl.featured;
    const fg = f ? P.white : P.ink;
    const soft = f ? 'C8D1FF' : P.inkSoft;
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x, y: 1.45, w: cw, h: 5.15, rectRadius: 0.12, fill: { color: f ? P.cobalt : P.white }, line: { type: 'none' },
      shadow: shadow(), objectName: `!!c${i + 1}`,
    });
    const names = [`!!c${i + 1}`];
    text(s, pl.name, {
      x: x + 0.3, y: 1.95, w: cw - 0.6, h: 0.6, fontFace: HEAD, fontSize: 26, bold: true, color: fg, objectName: `pl${i}-name`,
    });
    text(s, pl.for, { x: x + 0.3, y: 2.55, w: cw - 0.6, h: 0.6, fontSize: 14, color: soft, objectName: `pl${i}-for` });
    names.push(`pl${i}-name`, `pl${i}-for`);
    if (f) {
      pill(s, 'Рекомендуем', {
        x: x + 0.3, y: 1.62, w: 1.6, h: 0.32, fill: P.marking, color: P.ink, fontSize: 12, name: `pl${i}-badge`,
      });
      names.push(`pl${i}-badge`);
    }
    pl.rows.forEach(([k, v], r) => {
      const y = 3.35 + r * 0.62;
      text(s, k.toUpperCase(), {
        x: x + 0.3, y, w: cw - 0.6, h: 0.26, fontSize: 11, bold: true, charSpacing: 1, color: soft,
        objectName: `pl${i}-k${r}`,
      });
      text(s, v, { x: x + 0.3, y: y + 0.26, w: cw - 0.6, h: 0.34, fontSize: 15, color: fg, objectName: `pl${i}-v${r}` });
      names.push(`pl${i}-k${r}`, `pl${i}-v${r}`);
    });
    step(names.filter((n) => !n.startsWith('!!')), { delay: i ? 120 : 500, effect: 'fade' });
  });
  s.addNotes(
    'Три тарифа: «Объект» для одного склада, «Предприятие» для площадки с несколькими ' +
      'корпусами и своим транспортом и «Холдинг» для нескольких площадок. Стоимость считаем ' +
      'после короткого созвона. [клик]',
  );
}

// ================================================================ 13. Roadmap

const roadmap = [
  ['Реальные датчики', 'Приём по MQTT и OPC UA вместо симулятора'],
  ['Интеграции', 'СКУД и системы GPS-мониторинга'],
  ['Геокарта и BIM', 'Привязка к карте, импорт IFC-моделей зданий'],
  ['Мобильное приложение', 'Инциденты для службы охраны в телефоне'],
  ['Управление', 'Удалённая блокировка дверей и карт доступа'],
];
{
  const s = slide('Светлый', 'Финал');
  s.addText('Что дальше', { placeholder: 'title' });
  // The model sits on the right of the landing frame: cut a portrait strip of it.
  const iw = W - 6.75;
  const cropW = Math.round((1080 * iw) / 7.5);
  s.addImage({
    path: still('landing-loop.mp4', 6, `crop=${cropW}:1080:${1880 - cropW}:0`), x: 6.75, y: 0, w: iw, h: 7.5,
    objectName: 'rm-image',
  });
  roadmap.forEach(([head, body], i) => {
    const y = 1.6 + i * 1.02;
    s.addText(String(i + 1), {
      shape: pres.shapes.OVAL, x: M, y, w: 0.5, h: 0.5, fill: { color: P.cobalt }, line: { type: 'none' },
      fontFace: HEAD, fontSize: 18, bold: true, color: P.white, align: 'center', valign: 'middle', margin: 0,
      objectName: `rm${i}-num`,
    });
    text(s, head, {
      x: M + 0.75, y: y - 0.04, w: 5.2, h: 0.4, fontFace: HEAD, fontSize: 20, bold: true, color: P.ink,
      objectName: `rm${i}-head`,
    });
    text(s, body, { x: M + 0.75, y: y + 0.38, w: 5.2, h: 0.34, fontSize: 15, color: P.inkSoft, objectName: `rm${i}-body` });
    step([`rm${i}-num`, `rm${i}-head`, `rm${i}-body`], { delay: i ? 0 : 300, stagger: 0 });
  });
  s.addNotes(
    'Что дальше: приём реальных датчиков по MQTT и OPC UA, интеграция с СКУД и ' +
      'GPS-мониторингом, привязка к геокарте и импорт BIM-моделей зданий, мобильное приложение ' +
      'для охраны и удалённое управление, а не только мониторинг. [клик]',
  );
}

// ================================================================ 14. Thanks

{
  const s = slide('Светлый пустой');
  s.background = { color: 'EAEDF0' }; // the clip's own background, so its left edge is invisible
  // Shifted right (the overflow is cut off in the slide show) to clear the text.
  video(s, 'landing-loop.mp4', { x: 2.6, y: 0.35, w: W, h: 7.5, objectName: 'end-video' }, { loop: true });
  const mark = logo(s, 0.9, 1.45, 1.1, 'end-logo');
  text(s, 'Ракурс', {
    x: 2.2, y: 1.5, w: 4.5, h: 1.0, fontFace: HEAD, fontSize: 60, bold: true, color: P.ink, valign: 'middle',
    objectName: 'end-name',
  });
  text(s, 'Склады, транспорт и люди на одном экране', {
    x: 0.9, y: 2.85, w: 4.6, h: 0.9, fontSize: 22, color: P.inkSoft, objectName: 'end-tagline',
  });
  text(s, 'Спасибо!', {
    x: 0.9, y: 4.35, w: 5.0, h: 0.85, fontFace: HEAD, fontSize: 44, bold: true, color: P.cobalt, objectName: 'end-thanks',
  });
  text(s, 'Готовы ответить на вопросы', {
    x: 0.9, y: 5.2, w: 5.0, h: 0.5, fontSize: 22, color: P.ink, objectName: 'end-q',
  });
  step([...mark, 'end-name'], { delay: 300 });
  step(['end-tagline'], {});
  step(['end-thanks', 'end-q'], { delay: 200 });
  s.addNotes('Спасибо! «Ракурс»: склады, транспорт и люди на одном экране. Готовы ответить на вопросы.');
}

// ================================================================ post-processing

async function postProcess(file) {
  const zip = await JSZip.loadAsync(readFileSync(file));

  const themePart = 'ppt/theme/theme1.xml';
  const SLOTS = Object.keys(THEME.colors);
  const scheme =
    `<a:clrScheme name="${THEME.name}">` +
    SLOTS.map((k) => `<a:${k}><a:srgbClr val="${THEME.colors[k]}"/></a:${k}>`).join('') +
    '</a:clrScheme>';
  const theme = (await zip.file(themePart).async('string'))
    .replace(/<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/, () => scheme)
    .replace(/(<a:(?:theme|fontScheme)\b[^>]*?\bname=")[^"]*"/g, (_, head) => `${head}${THEME.name}"`);
  zip.file(themePart, theme);

  for (let i = 0; i < fx.length; i++) {
    const part = `ppt/slides/slide${i + 1}.xml`;
    let xml = await zip.file(part).async('string');
    xml = uniqueIds(xml);
    const ids = new Map([...xml.matchAll(/<p:cNvPr id="(\d+)" name="([^"]*)"/g)].map((m) => [decode(m[2]), m[1]]));
    const spOf = (name) => {
      const id = ids.get(name);
      if (!id) throw new Error(`slide ${i + 1}: no shape named ${name}`);
      return id;
    };
    const transition = fx[i].morph ? MORPH : FADE;
    const timing = timingXml(fx[i], spOf, xml);
    xml = xml.replace('</p:clrMapOvr>', `</p:clrMapOvr>${transition}${timing}`);
    zip.file(part, xml);
  }
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

function decode(s) {
  return s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/**
 * pptxgenjs numbers a video shape after its rel id, which can collide with another shape's id.
 * Video shapes keep theirs; any other shape with a taken id gets a fresh one.
 */
function uniqueIds(xml) {
  const MEDIA = /<p:cNvPr id="(\d+)"[^>]*><a:hlinkClick[^>]*ppaction:\/\/media/g;
  let next = Math.max(0, ...[...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  const seen = new Set([...xml.matchAll(MEDIA)].map((m) => m[1]));
  return xml.replace(/<p:cNvPr id="(\d+)"([^>]*)>(<a:hlinkClick[^>]*ppaction:\/\/media)?/g, (all, id, rest, media) => {
    if (media) return all;
    if (seen.has(id)) return `<p:cNvPr id="${next++}"${rest}>`;
    seen.add(id);
    return all;
  });
}

const MORPH =
  '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
  '<mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159">' +
  '<p:transition spd="slow" p14:dur="1400" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">' +
  '<p159:morph option="byObject"/></p:transition></mc:Choice>' +
  '<mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>';
const FADE = '<p:transition spd="med"><p:fade/></p:transition>';

/**
 * Builds <p:timing>: the main sequence starts with an automatic group (video + steps without
 * `click`), then one group per click. Effects inside a group run "with previous" with delays.
 */
function timingXml(f, spOf, slideXml) {
  if (!f.video && !f.steps.length) return '';
  let id = 2;
  const nid = () => ++id;
  const groups = [];
  let auto = { click: false, effects: [] };
  let t = 0; // running offset inside the current group, ms
  if (f.video) {
    auto.effects.push({ kind: 'video', spid: spOf(f.video.name), at: 0, ms: f.video.ms });
  }
  let group = auto;
  for (const st of f.steps) {
    if (st.click) {
      group = { click: true, effects: [] };
      groups.push(group);
      t = 0;
    }
    t += st.delay;
    st.names.forEach((name, k) => {
      group.effects.push({ kind: st.effect, spid: spOf(name), at: t + k * st.stagger, dur: st.dur });
    });
    t += st.names.length > 1 && st.stagger ? (st.names.length - 1) * st.stagger : 0;
    t += Math.round(st.dur * 0.6);
  }
  if (auto.effects.length) groups.unshift(auto);

  const tgt = (spid) => `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>`;
  const visible = (spid) =>
    `<p:set><p:cBhvr><p:cTn id="${nid()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>` +
    `${tgt(spid)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>` +
    '<p:to><p:strVal val="visible"/></p:to></p:set>';
  const effectXml = (e, nodeType) => {
    if (e.kind === 'video') {
      return (
        `<p:par><p:cTn id="${nid()}" presetID="1" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="${nodeType}">` +
        `<p:stCondLst><p:cond delay="${e.at}"/></p:stCondLst><p:childTnLst>` +
        `<p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr><p:cTn id="${nid()}" dur="${e.ms}" fill="hold"/>${tgt(e.spid)}</p:cBhvr></p:cmd>` +
        '</p:childTnLst></p:cTn></p:par>'
      );
    }
    const slideY = (from, to, ease) =>
      `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${nid()}" dur="${e.dur}" ${ease}="100000" fill="hold"/>${tgt(e.spid)}` +
      '<p:attrNameLst><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst>' +
      `<p:tav tm="0"><p:val><p:strVal val="${from}"/></p:val></p:tav>` +
      `<p:tav tm="100000"><p:val><p:strVal val="${to}"/></p:val></p:tav></p:tavLst></p:anim>`;
    if (e.kind === 'out') {
      // Exit: slides down off the slide, then hides. Same offset for every part of a group.
      const hide =
        `<p:set><p:cBhvr><p:cTn id="${nid()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="${e.dur - 1}"/></p:stCondLst></p:cTn>` +
        `${tgt(e.spid)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>` +
        '<p:to><p:strVal val="hidden"/></p:to></p:set>';
      return (
        `<p:par><p:cTn id="${nid()}" presetID="2" presetClass="exit" presetSubtype="4" fill="hold" grpId="1" nodeType="${nodeType}">` +
        `<p:stCondLst><p:cond delay="${e.at}"/></p:stCondLst><p:childTnLst>` +
        `${slideY('ppt_y', 'ppt_y+.7', 'accel')}${hide}</p:childTnLst></p:cTn></p:par>`
      );
    }
    if (e.kind === 'rise') {
      // Fly in from below the slide, the same distance for every part so a group moves as one.
      return (
        `<p:par><p:cTn id="${nid()}" presetID="2" presetClass="entr" presetSubtype="4" fill="hold" grpId="0" nodeType="${nodeType}">` +
        `<p:stCondLst><p:cond delay="${e.at}"/></p:stCondLst><p:childTnLst>` +
        `${visible(e.spid)}${slideY('#ppt_y+.7', '#ppt_y', 'decel')}</p:childTnLst></p:cTn></p:par>`
      );
    }
    const preset = { fade: [10, 0], up: [42, 0], wipe: [22, 8] }[e.kind];
    let body = visible(e.spid);
    const filter = e.kind === 'wipe' ? 'wipe(left)' : 'fade';
    body +=
      `<p:animEffect transition="in" filter="${filter}"><p:cBhvr><p:cTn id="${nid()}" dur="${e.dur}"/>${tgt(e.spid)}</p:cBhvr></p:animEffect>`;
    if (e.kind === 'up') {
      body +=
        `<p:anim calcmode="lin" valueType="num"><p:cBhvr><p:cTn id="${nid()}" dur="${e.dur}" decel="100000" fill="hold"/>${tgt(e.spid)}` +
        '<p:attrNameLst><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst>' +
        '<p:tav tm="0"><p:val><p:strVal val="#ppt_y+.03"/></p:val></p:tav>' +
        '<p:tav tm="100000"><p:val><p:strVal val="#ppt_y"/></p:val></p:tav></p:tavLst></p:anim>';
    }
    return (
      `<p:par><p:cTn id="${nid()}" presetID="${preset[0]}" presetClass="entr" presetSubtype="${preset[1]}" fill="hold" grpId="0" nodeType="${nodeType}">` +
      `<p:stCondLst><p:cond delay="${e.at}"/></p:stCondLst><p:childTnLst>${body}</p:childTnLst></p:cTn></p:par>`
    );
  };

  const groupXml = groups
    .map((g) => {
      const outer = nid();
      const inner = nid();
      const cond = g.click
        ? '<p:cond delay="indefinite"/>'
        : '<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>';
      const effects = g.effects
        .map((e, k) => effectXml(e, k === 0 ? (g.click ? 'clickEffect' : 'afterEffect') : 'withEffect'))
        .join('');
      return (
        `<p:par><p:cTn id="${outer}" fill="hold"><p:stCondLst>${cond}</p:stCondLst><p:childTnLst>` +
        `<p:par><p:cTn id="${inner}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>` +
        `${effects}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`
      );
    })
    .join('');

  let media = '';
  if (f.video) {
    const repeat = f.video.loop ? ' repeatCount="indefinite"' : '';
    media =
      `<p:video><p:cMediaNode vol="80000"><p:cTn id="${nid()}"${repeat} fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn>` +
      `${tgt(spOf(f.video.name))}</p:cMediaNode></p:video>`;
  }

  // Shapes that animate need a build entry per animation group (0 = entrance, 1 = exit).
  const spIds = new Set([...slideXml.matchAll(/<p:sp>\s*<p:nvSpPr>\s*<p:cNvPr id="(\d+)"/g)].map((m) => m[1]));
  const builds = new Set(
    groups.flatMap((g) => g.effects.filter((e) => e.kind !== 'video').map((e) => `${e.spid}:${e.kind === 'out' ? 1 : 0}`)),
  );
  const bld = [...builds]
    .map((b) => b.split(':'))
    .filter(([s]) => spIds.has(s))
    .map(([s, grp]) => `<p:bldP spid="${s}" grpId="${grp}" animBg="1"/>`);

  return (
    '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>' +
    '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>' +
    groupXml +
    '</p:childTnLst></p:cTn>' +
    '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>' +
    '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>' +
    media +
    '</p:childTnLst></p:cTn></p:par></p:tnLst>' +
    (bld.length ? `<p:bldLst>${bld.join('')}</p:bldLst>` : '') +
    '</p:timing>'
  );
}

await pres.writeFile({ fileName: OUT });
await postProcess(OUT);
console.log(`${OUT}  ${(readFileSync(OUT).length / 1048576).toFixed(1)} MB`);
