import { useId, useState } from 'react';
import { anchors } from '../content/brand';
import { faq } from '../content/sections';
import styles from './Faq.module.css';

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  const uid = useId();

  return (
    <section id={anchors.faq} className={`container section ${styles.faq}`}>
      <h2>{faq.title}</h2>
      <div className={styles.list}>
        {faq.items.map((item, i) => {
          const expanded = open === i;
          const panel = `${uid}-a${i}`;
          return (
            <div key={item.q} className={styles.item} data-open={expanded || undefined}>
              <h3 className={styles.q}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panel}
                  onClick={() => setOpen(expanded ? null : i)}
                >
                  {item.q}
                  <span className={styles.icon} aria-hidden="true" />
                </button>
              </h3>
              <div id={panel} className={styles.a} role="region" aria-label={item.q}>
                <div>
                  <p>{item.a}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
