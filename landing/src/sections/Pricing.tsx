import { Button } from '../components/Button';
import { anchors } from '../content/brand';
import { type PlanId, pricing } from '../content/sections';
import styles from './Pricing.module.css';

function Cell({ value }: { value: string | boolean }) {
  if (value === true) return <span className={styles.yes}>Есть</span>;
  if (value === false) return <span className={styles.no}>Нет</span>;
  return <>{value}</>;
}

/** Comparison table on wide screens, one block per plan on narrow ones. */
export function Pricing({ onChoose }: { onChoose: (plan: PlanId) => void }) {
  const { plans, rows, featured } = pricing;
  const choose = (name: string) => `Выбрать «${name}»`;

  return (
    <section id={anchors.pricing} className={`container section ${styles.pricing}`}>
      <header className={styles.header}>
        <h2>{pricing.title}</h2>
        <p className="lead">{pricing.lead}</p>
      </header>

      <table className={styles.table}>
        <thead>
          <tr>
            <td />
            {plans.map((p) => (
              <th key={p.id} scope="col" data-featured={p.id === featured || undefined}>
                <span className={styles.planName}>{p.name}</span>
                <span className={styles.planFor}>{p.for}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              {r.values.map((v, i) => (
                <td key={plans[i].id} data-featured={plans[i].id === featured || undefined}>
                  <Cell value={v} />
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <td />
            {plans.map((p) => (
              <td key={p.id} data-featured={p.id === featured || undefined}>
                <Button
                  variant={p.id === featured ? 'ink' : 'secondary'}
                  onClick={() => onChoose(p.id)}
                >
                  {choose(p.name)}
                </Button>
              </td>
            ))}
          </tr>
        </tbody>
      </table>

      <div className={styles.cards}>
        {plans.map((p, i) => (
          <article
            key={p.id}
            className={styles.card}
            data-featured={p.id === featured || undefined}
          >
            <h3 className={styles.planName}>{p.name}</h3>
            <p className={styles.planFor}>{p.for}</p>
            <dl>
              {rows.map((r) => (
                <div key={r.label}>
                  <dt>{r.label}</dt>
                  <dd>
                    <Cell value={r.values[i]} />
                  </dd>
                </div>
              ))}
            </dl>
            <Button
              variant={p.id === featured ? 'ink' : 'secondary'}
              onClick={() => onChoose(p.id)}
            >
              {choose(p.name)}
            </Button>
          </article>
        ))}
      </div>
    </section>
  );
}
