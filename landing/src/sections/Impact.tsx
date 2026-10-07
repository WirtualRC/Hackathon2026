import { type CSSProperties, useRef } from 'react';
import { impact } from '../content/sections';
import { useScrub } from '../lib/useScrub';
import styles from './Impact.module.css';

export function Impact() {
  const timelineRef = useRef<HTMLOListElement>(null);
  useScrub(timelineRef, 'top 70%', 'bottom 60%');

  return (
    <section className={styles.impact} aria-labelledby="impact-title">
      <div className={`container section ${styles.inner}`}>
        <header className={styles.header}>
          <h2 id="impact-title">{impact.title}</h2>
          <p className="lead">{impact.lead}</p>
        </header>

        <div className={styles.grid}>
          <ol ref={timelineRef} className={styles.timeline}>
            {impact.timeline.map((e, i) => (
              <li
                key={e.time}
                className={styles.event}
                data-alarm={i === 1 || undefined}
                style={{ '--at': i / (impact.timeline.length - 1) } as CSSProperties}
              >
                <time className={`num ${styles.time}`}>{e.time}</time>
                <p>{e.text}</p>
              </li>
            ))}
          </ol>

          <dl className={styles.facts}>
            {impact.facts.map((f) => (
              <div key={f.value} className={styles.fact}>
                <dt className="num">{f.value}</dt>
                <dd>{f.text}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className={styles.cases}>
          <h3>{impact.casesTitle}</h3>
          <p className={styles.casesNote}>{impact.casesNote}</p>
          <div className={styles.caseList}>
            {impact.cases.map((c) => (
              <article key={c.title} className={styles.case}>
                <h4>{c.title}</h4>
                <p>{c.text}</p>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
