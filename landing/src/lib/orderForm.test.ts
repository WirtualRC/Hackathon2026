import { describe, expect, it } from 'vitest';
import { buildJson, buildMailto, emptyOrder, orderId, orderText, validateOrder } from './orderForm';

const filled = {
  ...emptyOrder('enterprise'),
  company: 'ООО «Пример»',
  name: 'Анна',
  position: 'Начальник склада',
  email: 'anna@example.ru',
  phone: '+7 (900) 123-45-67',
  site: 'Склад' as const,
  buildings: '6',
  modules: ['История', 'Аналитика'],
  consent: true,
};

describe('order form', () => {
  it('accepts a complete order', () => {
    expect(validateOrder(filled)).toEqual({});
  });

  it('names every missing required field', () => {
    const e = validateOrder(emptyOrder());
    expect(Object.keys(e).sort()).toEqual(['company', 'consent', 'email', 'name']);
  });

  it('explains what is wrong with the email and phone', () => {
    const e = validateOrder({ ...filled, email: 'anna.example.ru', phone: '123' });
    expect(e.email).toMatch(/name@company/);
    expect(e.phone).toMatch(/10 цифр/);
  });

  it('wants counts as digits', () => {
    expect(validateOrder({ ...filled, buildings: 'шесть' }).buildings).toBeTruthy();
    expect(validateOrder({ ...filled, vehicles: '0' }).vehicles).toBeTruthy();
  });

  it('formats a short order number', () => {
    expect(orderId(new Date(2026, 9, 7, 23, 51))).toBe('R-261007-2351');
  });

  it('puts only filled fields into the text', () => {
    const text = orderText(filled, 'R-1');
    expect(text).toContain('Компания: ООО «Пример»');
    expect(text).toContain('Тариф: Предприятие');
    expect(text).not.toContain('Комментарий');
  });

  it('encodes the email subject and body', () => {
    const url = buildMailto(filled, 'R-1', 'hello@example.ru');
    expect(url.startsWith('mailto:hello@example.ru?subject=')).toBe(true);
    expect(decodeURIComponent(url.split('&body=')[1])).toBe(orderText(filled, 'R-1'));
  });

  it('exports JSON with the plan name and timestamp', () => {
    const json = JSON.parse(buildJson(filled, 'R-1', new Date('2026-10-07T20:00:00Z')));
    expect(json).toMatchObject({
      id: 'R-1',
      plan: 'Предприятие',
      createdAt: '2026-10-07T20:00:00.000Z',
    });
  });
});
