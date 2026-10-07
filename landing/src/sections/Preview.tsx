import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { anchors } from '../content/brand';
import { preview } from '../content/sections';
import { prefersReducedMotion } from '../lib/reducedMotion';
import styles from './Preview.module.css';

/** Plays the fly-over only while it is on screen (and never for reduced motion). */
function Flyover() {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video || prefersReducedMotion()) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) void video.play().catch(() => {});
      else video.pause();
    });
    io.observe(video);
    return () => io.disconnect();
  }, []);
  return (
    <figure className={styles.flyover}>
      <video
        ref={ref}
        className={styles.video}
        src={preview.video.src}
        poster={preview.video.poster}
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
      />
      <figcaption className={`container ${styles.flyoverText}`}>
        <p>{preview.video.text}</p>
      </figcaption>
    </figure>
  );
}

export function Preview() {
  const [active, setActive] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabs = preview.tabs;

  const select = (i: number) => {
    if (i === active) return;
    setPrev(active);
    setActive(i);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (active + step + tabs.length) % tabs.length;
    select(next);
    tabRefs.current[next]?.focus();
  };

  const tab = tabs[active];

  return (
    <section id={anchors.preview} className={styles.preview}>
      <div className={`container section ${styles.inner}`}>
        <header className={styles.header}>
          <h2>{preview.title}</h2>
          <p className={styles.lead}>{preview.lead}</p>
        </header>

        <div className={styles.tabs} role="tablist" aria-label="Экраны системы" onKeyDown={onKey}>
          {tabs.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={i === active}
              aria-controls="preview-panel"
              tabIndex={i === active ? 0 : -1}
              className={styles.tab}
              onClick={() => select(i)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div
          id="preview-panel"
          role="tabpanel"
          aria-labelledby={`tab-${tab.id}`}
          className={styles.monitor}
        >
          <div className={styles.screen}>
            {tabs.map((t, i) => (
              <img
                key={t.id}
                src={t.image}
                alt={i === active ? t.caption : ''}
                width={1920}
                height={1080}
                loading={i === 0 ? 'eager' : 'lazy'}
                decoding="async"
                className={styles.shot}
                data-state={i === active ? 'active' : i === prev ? 'prev' : undefined}
              />
            ))}
            <div key={tab.id} className={styles.callouts} aria-hidden="true">
              {tab.callouts.map((c) => (
                <span
                  key={c.text}
                  className={styles.callout}
                  data-side={c.side}
                  style={{ left: `${c.x}%`, top: `${c.y}%` }}
                >
                  <span className={styles.calloutText}>{c.text}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
        <p className={styles.caption}>{tab.caption}</p>
      </div>
      <Flyover />
    </section>
  );
}
