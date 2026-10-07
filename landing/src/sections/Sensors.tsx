import { useState } from 'react';
import { WarehouseCutaway } from '../components/WarehouseCutaway';
import { anchors } from '../content/brand';
import { sensors } from '../content/sections';
import styles from './Sensors.module.css';

export function Sensors() {
  const [active, setActive] = useState<string>(sensors.types[0].id);

  return (
    <section id={anchors.sensors} className={`container section ${styles.sensors}`}>
      <header className={styles.header}>
        <h2>{sensors.title}</h2>
        <p className="lead">{sensors.lead}</p>
      </header>

      <div className={styles.grid}>
        <ul className={styles.list}>
          {sensors.types.map((t) => {
            const on = t.id === active;
            return (
              <li key={t.id}>
                <button
                  type="button"
                  className={styles.item}
                  aria-pressed={on}
                  onPointerEnter={() => setActive(t.id)}
                  onFocus={() => setActive(t.id)}
                  onClick={() => setActive(t.id)}
                >
                  <span className={styles.name}>{t.name}</span>
                  <span className={styles.detail} hidden={!on}>
                    {t.text}
                    <span className={styles.sample}>{t.sample}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className={styles.figure}>
          <WarehouseCutaway active={active} />
        </div>
      </div>
      <p className={styles.note}>{sensors.note}</p>
    </section>
  );
}
