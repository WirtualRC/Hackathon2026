import { describe, expect, it } from 'vitest';
import { ENTITY_BY_KEY, type Row } from './entities';
import { FormErrors, initValues, toBody, type FormValues } from './formValues';

const sensors = ENTITY_BY_KEY.get('sensors')!;
const users = ENTITY_BY_KEY.get('users')!;
const rooms = ENTITY_BY_KEY.get('rooms')!;

const sensorRow: Row = {
  id: 5,
  code: 'S-1',
  name: 'Дым',
  type: 'smoke',
  building_id: 2,
  room_id: 7,
  x: 10,
  y: 20,
  floor: 1,
  config: { threshold: 0.3 },
};

describe('admin form values', () => {
  it('round-trips a row without changes to an empty PATCH', () => {
    const values = initValues(sensors, sensorRow);
    expect(values.position).toEqual([[10, 20]]);
    expect(values.room_id).toBe('7');
    expect(toBody(sensors, values, sensorRow)).toEqual({});
  });

  it('sends only changed fields, converting types', () => {
    const values: FormValues = {
      ...initValues(sensors, sensorRow),
      position: [[11, 20]],
      room_id: null,
    };
    expect(toBody(sensors, values, sensorRow)).toEqual({ x: 11, room_id: null });
  });

  it('validates required fields and JSON on create', () => {
    const values = { ...initValues(sensors), code: 'S-2', name: 'Новый', config: '{bad' };
    try {
      toBody(sensors, values);
      throw new Error('expected FormErrors');
    } catch (err) {
      expect(err).toBeInstanceOf(FormErrors);
      expect((err as FormErrors).fields).toMatchObject({
        type: 'Поле обязательно',
        x: 'Поставьте точку на карте',
        config: 'Некорректный JSON',
      });
    }
  });

  it('requires a password on create only, numeric selects become numbers', () => {
    const userRow: Row = {
      id: 1,
      login: 'op',
      full_name: 'Оп',
      role: 'dispatcher',
      is_active: true,
    };
    expect(toBody(users, initValues(users, userRow), userRow)).toEqual({});
    expect(() =>
      toBody(users, { ...initValues(users), login: 'x', full_name: 'X', role: 'admin' }),
    ).toThrow(FormErrors);
    const room = toBody(rooms, {
      ...initValues(rooms),
      building_id: '3',
      code: 'R-1',
      name: 'Комната',
      type: 'office',
      access_level: '2',
      polygon: [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
    });
    expect(room).toMatchObject({ building_id: 3, access_level: 2, floor: 1, capacity: 0 });
  });
});
