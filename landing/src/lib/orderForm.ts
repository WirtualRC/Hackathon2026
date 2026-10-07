import type { PlanId } from '../content/sections';

/** The order form: values, validation and the two ways out (email, file). Nothing is sent anywhere. */

export const siteTypes = ['Склад', 'Производство', 'Логистический центр', 'Другое'] as const;
export type SiteType = (typeof siteTypes)[number];

export const modules = [
  '3D-карта и этажи',
  'Транспорт и КПП',
  'СКУД и люди',
  'Датчики и инциденты',
  'История',
  'Аналитика',
] as const;

export const planNames: Record<PlanId | 'unknown', string> = {
  object: 'Объект',
  enterprise: 'Предприятие',
  holding: 'Холдинг',
  unknown: 'Пока не знаю',
};

export interface OrderValues {
  company: string;
  name: string;
  position: string;
  email: string;
  phone: string;
  site: SiteType | '';
  buildings: string;
  vehicles: string;
  plan: PlanId | 'unknown';
  modules: string[];
  comment: string;
  consent: boolean;
}

export type OrderErrors = Partial<Record<keyof OrderValues, string>>;

export const emptyOrder = (plan: PlanId | 'unknown' = 'unknown'): OrderValues => ({
  company: '',
  name: '',
  position: '',
  email: '',
  phone: '',
  site: '',
  buildings: '',
  vehicles: '',
  plan,
  modules: [],
  comment: '',
  consent: false,
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function countField(v: string): boolean {
  const t = v.trim();
  return t === '' || (/^\d{1,5}$/.test(t) && Number(t) > 0);
}

export function validateOrder(v: OrderValues): OrderErrors {
  const e: OrderErrors = {};
  if (!v.company.trim()) e.company = 'Укажите название компании';
  if (!v.name.trim()) e.name = 'Укажите, как к вам обращаться';
  if (!v.email.trim()) e.email = 'Укажите email — пришлём на него расчёт';
  else if (!EMAIL.test(v.email.trim()))
    e.email = 'Проверьте email: нужен адрес вида name@company.ru';
  const digits = v.phone.replace(/\D/g, '');
  if (v.phone.trim() && digits.length < 10) e.phone = 'В номере должно быть не меньше 10 цифр';
  if (!countField(v.buildings)) e.buildings = 'Укажите число зданий цифрами';
  if (!countField(v.vehicles)) e.vehicles = 'Укажите число машин цифрами';
  if (!v.consent) e.consent = 'Отметьте согласие — без него мы не сможем ответить';
  return e;
}

/** Short human-friendly number, e.g. R-261007-2351. */
export function orderId(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `R-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function orderText(v: OrderValues, id: string): string {
  const lines: [string, string][] = [
    ['Заявка', id],
    ['Компания', v.company.trim()],
    ['Контакт', [v.name.trim(), v.position.trim()].filter(Boolean).join(', ')],
    ['Email', v.email.trim()],
    ['Телефон', v.phone.trim()],
    ['Тип объекта', v.site],
    ['Зданий', v.buildings.trim()],
    ['Единиц транспорта', v.vehicles.trim()],
    ['Тариф', planNames[v.plan]],
    ['Модули', v.modules.join(', ')],
    ['Комментарий', v.comment.trim()],
  ];
  return lines
    .filter(([, value]) => value)
    .map(([k, value]) => `${k}: ${value}`)
    .join('\n');
}

export function buildMailto(v: OrderValues, id: string, to: string): string {
  const subject = `Заявка ${id}: ${v.company.trim()}`;
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(orderText(v, id))}`;
}

export function buildJson(v: OrderValues, id: string, createdAt: Date): string {
  const { consent, ...fields } = v;
  return JSON.stringify(
    { id, createdAt: createdAt.toISOString(), ...fields, plan: planNames[v.plan], consent },
    null,
    2,
  );
}
