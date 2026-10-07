import { describe, expect, it } from 'vitest';
import { canOpen } from '../app/roles';
import { ApiError, errorText, fieldErrors } from './client';

describe('API error helpers', () => {
  it('reads string and list details', () => {
    expect(errorText({ detail: 'Неверный логин или пароль' })).toBe('Неверный логин или пароль');
    const body = {
      detail: [
        { loc: ['body', 'polygon'], msg: 'Полигон самопересекается', type: 'value_error' },
        { loc: ['body', 'x'], msg: 'Вне помещения', type: 'value_error' },
      ],
    };
    expect(errorText(body)).toBe('Полигон самопересекается; Вне помещения');
    expect(fieldErrors(body)).toEqual({ polygon: 'Полигон самопересекается', x: 'Вне помещения' });
    expect(errorText(undefined, 'запасной')).toBe('запасной');
  });

  it('ApiError carries status and message', () => {
    const err = new ApiError(409, { detail: 'Объект используется: датчики' });
    expect(err.status).toBe(409);
    expect(err.message).toBe('Объект используется: датчики');
  });
});

describe('section roles', () => {
  it('hides admin and analytics by role', () => {
    expect(canOpen('/admin', 'admin')).toBe(true);
    expect(canOpen('/admin', 'dispatcher')).toBe(false);
    expect(canOpen('/analytics', 'security')).toBe(false);
    expect(canOpen('/analytics', 'dispatcher')).toBe(true);
    expect(canOpen('/incidents', 'security')).toBe(true);
    expect(canOpen('/', undefined)).toBe(true);
  });
});
