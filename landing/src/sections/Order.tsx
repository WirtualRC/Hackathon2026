import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { anchors, brand } from '../content/brand';
import type { PlanId } from '../content/sections';
import {
  buildJson,
  buildMailto,
  emptyOrder,
  modules,
  type OrderErrors,
  orderId,
  type OrderValues,
  planNames,
  siteTypes,
  validateOrder,
} from '../lib/orderForm';
import styles from './Order.module.css';

const nextSteps = [
  'Созвон на 30 минут: площадка, датчики, задачи диспетчеров.',
  'Демо на вашем генплане: покажем, как будет выглядеть ваш объект.',
  'Расчёт стоимости и сроков внедрения.',
];

/** Order of fields for focusing the first error. */
const fieldOrder: (keyof OrderValues)[] = [
  'company',
  'name',
  'email',
  'phone',
  'buildings',
  'vehicles',
  'consent',
];

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.field} data-invalid={error ? true : undefined}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      ) : (
        hint && <p className={styles.hint}>{hint}</p>
      )}
    </div>
  );
}

interface Done {
  id: string;
  values: OrderValues;
  at: Date;
}

export function Order({ plan }: { plan: PlanId | null }) {
  const [values, setValues] = useState<OrderValues>(() => emptyOrder(plan ?? 'unknown'));
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  // A plan picked in the pricing table lands in the form (state adjusted during render).
  const [seenPlan, setSeenPlan] = useState(plan);
  if (plan !== seenPlan) {
    setSeenPlan(plan);
    if (plan) setValues((v) => ({ ...v, plan }));
  }

  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  const errors: OrderErrors = useMemo(
    () => (submitted ? validateOrder(values) : {}),
    [submitted, values],
  );

  const set = <K extends keyof OrderValues>(key: K, value: OrderValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const text = (
    key: 'company' | 'name' | 'position' | 'email' | 'phone' | 'buildings' | 'vehicles',
  ) => ({
    id: `order-${key}`,
    name: key,
    value: values[key],
    onChange: (e: { target: { value: string } }) => set(key, e.target.value),
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `order-${key}-error` : undefined,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    const found = validateOrder(values);
    const first = fieldOrder.find((k) => found[k]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setPending(true);
    window.setTimeout(() => {
      const at = new Date();
      setDone({ id: orderId(at), values, at });
      setPending(false);
    }, 700);
  };

  const download = () => {
    if (!done) return;
    const blob = new Blob([buildJson(done.values, done.id, done.at)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zayavka-${done.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const reset = () => {
    setDone(null);
    setSubmitted(false);
    setValues(emptyOrder(plan ?? 'unknown'));
  };

  return (
    <section id={anchors.order} className={styles.order}>
      <div className={`container section ${styles.inner}`}>
        <div className={styles.intro}>
          <h2>Покажем систему на вашем генплане</h2>
          <p className={styles.lead}>
            Оставьте заявку — свяжемся в течение рабочего дня. Что будет дальше:
          </p>
          <ol className={styles.next}>
            {nextSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>

        <div className={styles.panel}>
          {done ? (
            <div className={styles.done}>
              <div className={styles.road} aria-hidden="true">
                <svg viewBox="0 0 64 28" className={styles.truck}>
                  <rect
                    x="2"
                    y="4"
                    width="38"
                    height="16"
                    rx="1.5"
                    fill="var(--paper)"
                    stroke="var(--ink)"
                    strokeWidth="2"
                  />
                  <path
                    d="M42 9h10l8 7v4H42z"
                    fill="var(--cobalt)"
                    stroke="var(--ink)"
                    strokeWidth="2"
                  />
                  <circle cx="12" cy="22" r="4" fill="var(--ink)" />
                  <circle cx="50" cy="22" r="4" fill="var(--ink)" />
                </svg>
              </div>
              <h3 ref={doneRef} tabIndex={-1}>
                Заявка оформлена
              </h3>
              <p className={styles.number}>
                Номер <span className="num">{done.id}</span>
              </p>
              <p>
                Отправьте её письмом — откроется почта с уже заполненной заявкой. Или скачайте файл
                и пришлите любым удобным способом.
              </p>
              <div className={styles.doneActions}>
                <a
                  className={styles.mailButton}
                  href={buildMailto(done.values, done.id, brand.email)}
                >
                  Отправить письмом
                </a>
                <Button variant="secondary" onClick={download}>
                  Скачать заявку (.json)
                </Button>
              </div>
              <button type="button" className={styles.again} onClick={reset}>
                Оформить ещё одну заявку
              </button>
            </div>
          ) : (
            <form ref={formRef} className={styles.form} onSubmit={submit} noValidate>
              <div className={styles.row}>
                <Field id="order-company" label="Компания" error={errors.company}>
                  <input {...text('company')} autoComplete="organization" required />
                </Field>
                <Field id="order-name" label="Как к вам обращаться" error={errors.name}>
                  <input {...text('name')} autoComplete="name" required />
                </Field>
              </div>
              <div className={styles.row}>
                <Field id="order-email" label="Email" error={errors.email}>
                  <input
                    {...text('email')}
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    required
                  />
                </Field>
                <Field id="order-phone" label="Телефон" error={errors.phone} hint="Необязательно">
                  <input {...text('phone')} type="tel" autoComplete="tel" inputMode="tel" />
                </Field>
              </div>
              <Field id="order-position" label="Должность" hint="Необязательно">
                <input {...text('position')} autoComplete="organization-title" />
              </Field>

              <fieldset className={styles.group}>
                <legend>Тип объекта</legend>
                <div className={styles.segments}>
                  {siteTypes.map((t) => (
                    <label key={t} className={styles.segment}>
                      <input
                        type="radio"
                        name="site"
                        value={t}
                        checked={values.site === t}
                        onChange={() => set('site', t)}
                      />
                      <span>{t}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className={styles.row}>
                <Field id="order-buildings" label="Зданий на площадке" error={errors.buildings}>
                  <input {...text('buildings')} inputMode="numeric" />
                </Field>
                <Field id="order-vehicles" label="Единиц транспорта" error={errors.vehicles}>
                  <input {...text('vehicles')} inputMode="numeric" />
                </Field>
              </div>

              <Field id="order-plan" label="Тариф">
                <select
                  id="order-plan"
                  name="plan"
                  value={values.plan}
                  onChange={(e) => set('plan', e.target.value as OrderValues['plan'])}
                >
                  {(Object.keys(planNames) as OrderValues['plan'][]).map((p) => (
                    <option key={p} value={p}>
                      {planNames[p]}
                    </option>
                  ))}
                </select>
              </Field>

              <fieldset className={styles.group}>
                <legend>Что важно в первую очередь</legend>
                <div className={styles.chips}>
                  {modules.map((m) => {
                    const on = values.modules.includes(m);
                    return (
                      <label key={m} className={styles.chip}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() =>
                            set(
                              'modules',
                              on ? values.modules.filter((x) => x !== m) : [...values.modules, m],
                            )
                          }
                        />
                        <span>{m}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <Field id="order-comment" label="Комментарий" hint="Необязательно">
                <textarea
                  id="order-comment"
                  name="comment"
                  rows={3}
                  value={values.comment}
                  onChange={(e) => set('comment', e.target.value)}
                />
              </Field>

              <div className={styles.consent} data-invalid={errors.consent ? true : undefined}>
                <label>
                  <input
                    type="checkbox"
                    name="consent"
                    checked={values.consent}
                    onChange={(e) => set('consent', e.target.checked)}
                    aria-invalid={errors.consent ? true : undefined}
                    aria-describedby={errors.consent ? 'order-consent-error' : undefined}
                  />
                  <span>Согласен на обработку персональных данных, чтобы ответить на заявку</span>
                </label>
                {errors.consent && (
                  <p id="order-consent-error" className={styles.error}>
                    {errors.consent}
                  </p>
                )}
              </div>

              <Button type="submit" size="lg" disabled={pending}>
                {pending ? 'Оформляем…' : 'Оставить заявку'}
              </Button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
