import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ButtonLink } from '../components/Button';
import { FOOTPRINT_LENGTH, markShapes } from '../components/logoGeometry';
import { anchors as pageAnchors, brand } from '../content/brand';
import {
  chapters,
  hero,
  heroChips,
  incidentCard,
  lprCard,
  MODEL_DAY_START,
} from '../content/story';
import { ScrollTrigger } from '../lib/gsap';
import { prefersReducedMotion } from '../lib/reducedMotion';
import { setScrollLocked } from '../lib/smoothScroll';
import { anchorRef, onFrame } from '../hero/anchors';
import { HeroCanvas } from '../hero/HeroCanvas';
import { buildIntro, type IntroRefs, primeIntro } from '../hero/intro';
import { smoothstep } from '../hero/random';
import { BAR_MAX, buildings, fillBars, pins } from '../hero/site/layout';
import { clock, fx, intro, pointer, sceneFlags, story } from '../hero/state';
import { chapterWindows, MAX_REWIND, windowWeight } from '../hero/storyTimeline';
import styles from './World.module.css';

const INTRO_SEEN_KEY = 'rakurs:intro-seen';

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

function readSeen(): boolean {
  try {
    return sessionStorage.getItem(INTRO_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSeen(): void {
  try {
    sessionStorage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Storage may be unavailable (private mode); the intro just plays again next time.
  }
}

const byId = (id: string) => buildings.find((b) => b.id === id)!;

// ---- anchored elements (module-level specs keep ref callbacks stable) ----

const heroOnly = () => intro.chips * (1 - smoothstep(0, 0.035, story.p));

const chipPoints: Record<string, THREE.Vector3> = {
  crossdock: new THREE.Vector3(-20, 21, -66),
  wh2: new THREE.Vector3(pins[0].x, 21, pins[0].z),
  checkpoint: new THREE.Vector3(37, 13, 122),
};
const chipRefs = Object.fromEntries(
  heroChips.map((c) => [c.id, anchorRef({ world: () => chipPoints[c.id], opacity: heroOnly })]),
);

const hoverPoint = new THREE.Vector3();
const hoverRef = anchorRef({
  world: () => {
    const b = buildings.find((x) => x.id === sceneFlags.hovered);
    if (!b) return null;
    return hoverPoint.set(b.x, b.h + 4, b.z);
  },
  opacity: () => (sceneFlags.hovered && story.p < 0.01 ? 1 : 0),
});

const lprRef = anchorRef({ world: () => new THREE.Vector3(37, 9, 122), opacity: () => fx.lpr });

const wh2 = byId('wh2');
const incidentRef = anchorRef({
  world: () => new THREE.Vector3(pins[0].x, wh2.h + 12, pins[0].z),
  opacity: () => smoothstep(0.35, 0.9, fx.alert),
});

const barPoints = fillBars.map(() => new THREE.Vector3());
const barRefs = fillBars.map((b, i) => {
  const def = byId(b.id);
  return anchorRef({
    world: () => barPoints[i].set(def.x, def.h + 6 + b.fill * BAR_MAX * fx.bars, def.z),
    opacity: () => smoothstep(0.5, 1, fx.bars),
  });
});

function formatClock(seconds: number): string {
  const s = Math.floor(seconds) % 86400;
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function World() {
  const worldRef = useRef<HTMLElement>(null);
  const chapterRefs = useRef<(HTMLElement | null)[]>([]);
  const chaptersRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const scrubRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const hoverTextRef = useRef<HTMLSpanElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const footprintRef = useRef<SVGPolygonElement>(null);
  const topRef = useRef<SVGPolygonElement>(null);
  const leftRef = useRef<SVGPolygonElement>(null);
  const rightRef = useRef<SVGPolygonElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const lettersRef = useRef<(HTMLSpanElement | null)[]>([]);
  const heroLinesRef = useRef<(HTMLSpanElement | null)[]>([]);
  const heroRestRef = useRef<(HTMLElement | null)[]>([]);
  const [webgl] = useState(hasWebGL);
  const [active, setActive] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [showStats] = useState(() => new URLSearchParams(location.search).has('stats'));
  /** Starts the intro; set by the intro effect, called once the canvas has compiled. */
  const startIntro = useRef<() => void>(() => {});

  // Intro: prime before paint, then play (or jump to the end).
  useLayoutEffect(() => {
    const refs: IntroRefs = {
      overlay: overlayRef.current!,
      logo: logoRef.current!,
      footprint: footprintRef.current!,
      top: topRef.current!,
      left: leftRef.current!,
      right: rightRef.current!,
      dot: dotRef.current!,
      letters: lettersRef.current.filter((x): x is HTMLSpanElement => !!x),
      heroLines: heroLinesRef.current.filter((x): x is HTMLSpanElement => !!x),
      heroRest: heroRestRef.current.filter((x): x is HTMLElement => !!x),
    };
    sceneFlags.reduced = prefersReducedMotion();
    sceneFlags.introDone = false;
    document.documentElement.dataset.intro = 'on';
    primeIntro(refs);

    const finish = () => {
      sceneFlags.introDone = true;
      document.documentElement.dataset.intro = 'done';
      setScrollLocked(false);
      writeSeen();
      removeSkip();
    };
    const tl = buildIntro(refs, finish);
    const skip = () => tl.progress(1);
    const skipEvents = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    const removeSkip = () => skipEvents.forEach((e) => window.removeEventListener(e, skip));

    let fallback = 0;
    if (sceneFlags.reduced || window.scrollY > 10 || !webgl) {
      tl.progress(1);
    } else {
      setScrollLocked(true);
      skipEvents.forEach((e) => window.addEventListener(e, skip, { passive: true }));
      let started = false;
      startIntro.current = () => {
        if (started) return;
        started = true;
        window.clearTimeout(fallback);
        tl.timeScale(readSeen() ? 2.8 : 1).play(0);
      };
      fallback = window.setTimeout(() => startIntro.current(), 5000);
    }
    return () => {
      window.clearTimeout(fallback);
      removeSkip();
      tl.kill();
      setScrollLocked(false);
    };
  }, [webgl]);

  // Scroll progress through the pinned block drives the story.
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    const update = (p: number) => {
      story.p = p;
      let shade = 0;
      chapterRefs.current.forEach((el, i) => {
        if (!el) return;
        const w = windowWeight(p, chapterWindows[i], 0.03);
        shade = Math.max(shade, w);
        el.style.opacity = w.toFixed(3);
        el.style.visibility = w > 0.001 ? 'visible' : 'hidden';
        el.style.transform = `translateY(${((1 - w) * (p < chapterWindows[i][0] ? 24 : -24)).toFixed(1)}px)`;
      });
      chaptersRef.current?.style.setProperty('--shade', shade.toFixed(3));
      if (heroRef.current)
        heroRef.current.style.opacity = (1 - smoothstep(0.005, 0.045, p)).toFixed(3);
      const tlw = windowWeight(p, chapterWindows[3], 0.03);
      if (timelineRef.current) {
        timelineRef.current.style.opacity = tlw.toFixed(3);
        timelineRef.current.style.visibility = tlw > 0.001 ? 'visible' : 'hidden';
      }
    };
    const st = ScrollTrigger.create({
      trigger: world,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => update(self.progress),
    });
    update(st.progress);
    return () => st.kill();
  }, []);

  // DOM read-outs tied to the model clock.
  useEffect(
    () =>
      onFrame(() => {
        const rewind = fx.rewind;
        if (scrubRef.current)
          scrubRef.current.style.left = `${((1 - rewind / MAX_REWIND) * 100).toFixed(2)}%`;
        if (timeRef.current) {
          timeRef.current.textContent =
            rewind < 1 ? 'Сейчас' : formatClock(MODEL_DAY_START + clock.t - rewind);
        }
        const hovered = buildings.find((b) => b.id === sceneFlags.hovered);
        if (hovered && hoverTextRef.current && hoverTextRef.current.textContent !== hovered.name) {
          hoverTextRef.current.textContent = hovered.name;
        }
      }),
    [],
  );

  // Pause rendering once the block is off screen; track the pointer for parallax.
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    const io = new IntersectionObserver(([e]) => setActive(e.isIntersecting), {
      rootMargin: '200px',
    });
    io.observe(world);
    const move = (e: PointerEvent) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      io.disconnect();
      window.removeEventListener('pointermove', move);
    };
  }, []);

  const full = markShapes(0);

  return (
    <section id="top" ref={worldRef} className={styles.world} aria-label="Возможности системы">
      <div className={styles.stage}>
        {webgl ? (
          <HeroCanvas active={active} showStats={showStats} onReady={() => startIntro.current()} />
        ) : (
          <div className={styles.fallback} role="img" aria-label="Макет предприятия" />
        )}

        <div className={styles.anchors} aria-hidden="true">
          {heroChips.map((c) => (
            <div key={c.id} ref={chipRefs[c.id]} className={styles.chip}>
              <span className={styles.chipName}>{c.name}</span>
              <span className={styles.chipValue}>
                <span className="num">{c.value}</span> {c.unit}
              </span>
            </div>
          ))}
          <div ref={hoverRef} className={styles.hoverLabel}>
            <span ref={hoverTextRef} />
          </div>
          <div ref={lprRef} className={`${styles.card} ${styles.darkCard}`}>
            <span className={styles.cardMeta}>{lprCard.title}</span>
            <span className={`num ${styles.plate}`}>{lprCard.plate}</span>
            <span className={styles.cardOk}>{lprCard.status}</span>
          </div>
          {fillBars.map((b, i) => (
            <div key={b.id} ref={barRefs[i]} className={styles.barLabel}>
              <span className="num">{Math.round(b.fill * 100)} %</span>
              <span>{byId(b.id).name}</span>
            </div>
          ))}
        </div>

        <div
          ref={incidentRef}
          className={`${styles.card} ${styles.incident}`}
          data-accepted={accepted || undefined}
        >
          <span className={styles.cardMeta}>
            <span className="num">{incidentCard.time}</span>
          </span>
          <strong className={styles.incidentTitle}>{incidentCard.title}</strong>
          <span className={styles.cardMeta}>{incidentCard.place}</span>
          <button
            type="button"
            className={styles.accept}
            onClick={() => setAccepted(true)}
            disabled={accepted}
          >
            {accepted ? incidentCard.accepted : incidentCard.accept}
          </button>
        </div>

        <div ref={chaptersRef} className={styles.chapters}>
          {chapters.map((c, i) => (
            <article
              key={c.title}
              ref={(el) => {
                chapterRefs.current[i] = el;
              }}
              className={styles.chapter}
            >
              <p className={styles.chapterStep}>
                <span className="num">{i + 1}</span> из {chapters.length}
              </p>
              <h2 className={styles.chapterTitle}>{c.title}</h2>
              <p className={styles.chapterText}>{c.text}</p>
            </article>
          ))}
        </div>

        <div ref={timelineRef} className={styles.timeline} aria-hidden="true">
          <div className={styles.track}>
            <div ref={scrubRef} className={styles.scrub}>
              <span ref={timeRef} className="num" />
            </div>
          </div>
        </div>
      </div>

      <div ref={heroRef} className={styles.hero}>
        <div className={`container ${styles.heroInner}`}>
          <h1 className={styles.title}>
            {hero.title.map((line, i) => (
              <span key={line} className={styles.mask}>
                <span
                  ref={(el) => {
                    heroLinesRef.current[i] = el;
                  }}
                  className={styles.line}
                >
                  {line}
                </span>
              </span>
            ))}
          </h1>
          <p
            ref={(el) => {
              heroRestRef.current[0] = el;
            }}
            className={styles.lead}
          >
            {hero.lead}
          </p>
          <div
            ref={(el) => {
              heroRestRef.current[1] = el;
            }}
            className={styles.actions}
          >
            <ButtonLink href={`#${pageAnchors.order}`} size="lg">
              {hero.primary}
            </ButtonLink>
            <ButtonLink href={`#${pageAnchors.story}`} size="lg" variant="secondary">
              {hero.secondary}
            </ButtonLink>
          </div>
        </div>
      </div>

      <div id={pageAnchors.story} className={styles.storyAnchor} />

      <div ref={overlayRef} className={styles.introOverlay} aria-hidden="true">
        <div ref={logoRef} className={styles.introLogo}>
          <svg viewBox="0 0 48 48" className={styles.introMark}>
            <polygon
              ref={footprintRef}
              points={full.footprint}
              fill="none"
              stroke="var(--ink)"
              strokeWidth={1.2}
              strokeLinejoin="round"
              strokeDasharray={FOOTPRINT_LENGTH}
            />
            <polygon ref={leftRef} points={full.left} fill="var(--cobalt)" />
            <polygon ref={rightRef} points={full.right} fill="var(--ink)" />
            <polygon ref={topRef} points={full.top} fill="var(--marking)" />
            <circle ref={dotRef} cx={full.dot[0]} cy={full.dot[1]} r={2.6} fill="var(--ink)" />
          </svg>
          <span className={styles.introWord}>
            {[...brand.name].map((ch, i) => (
              <span key={i} className={styles.letterMask}>
                <span
                  ref={(el) => {
                    lettersRef.current[i] = el;
                  }}
                  className={styles.letter}
                >
                  {ch}
                </span>
              </span>
            ))}
          </span>
        </div>
      </div>
    </section>
  );
}
