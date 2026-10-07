import { type CSSProperties, useRef } from 'react';
import { anchors } from '../content/brand';
import { how } from '../content/sections';
import { useScrub } from '../lib/useScrub';
import styles from './HowItWorks.module.css';

function Connector() {
  return (
    <div className={styles.connector} aria-hidden="true">
      <span className={styles.wire} />
      {[0, 1, 2].map((i) => (
        <span key={i} className={styles.packet} style={{ '--i': i } as CSSProperties} />
      ))}
    </div>
  );
}

export function HowItWorks() {
  const flowRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLOListElement>(null);
  useScrub(flowRef, 'top 80%', 'bottom 40%');
  useScrub(stepsRef, 'top 80%', 'bottom 50%');

  return (
    <section id={anchors.how} className={`container section ${styles.how}`}>
      <header className={styles.header}>
        <h2>{how.title}</h2>
        <p className="lead">{how.lead}</p>
      </header>

      <div ref={flowRef} className={styles.flow}>
        {how.flow.map((node, i) => (
          <div key={node.title} className={styles.flowItem}>
            {i > 0 && <Connector />}
            <div className={styles.node} data-core={i === 1 || undefined}>
              <h3>{node.title}</h3>
              <p>{node.text}</p>
            </div>
          </div>
        ))}
      </div>

      <h3 className={styles.stepsTitle}>{how.stepsTitle}</h3>
      <ol ref={stepsRef} className={styles.steps}>
        {how.steps.map((s, i) => (
          <li key={s.title} className={styles.step}>
            <span className={`num ${styles.stepNum}`}>{i + 1}</span>
            <h4>{s.title}</h4>
            <p>{s.text}</p>
            <span className={styles.stepTime}>{s.time}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
