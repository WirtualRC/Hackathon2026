import { describe, expect, it } from 'vitest';
import type { SensorState } from '../api/wsTypes';
import { formatSensorValue, num, worstStatus } from './format';

const st = (
  value: number | null,
  payload = {},
  status: SensorState['status'] = 'ok',
): SensorState => ({
  id: 1,
  value,
  payload,
  status,
});

describe('format', () => {
  it('uses a real minus sign and comma decimals', () => {
    expect(num(-19.44)).toBe('−19,4');
    expect(num(5)).toBe('5,0');
    expect(num(-0.01)).toBe('0,0');
  });

  it('formats sensor readings in Russian', () => {
    expect(formatSensorValue('climate', st(-19.4, { humidity: 62 }))).toBe('−19,4 °C · 62 %');
    expect(formatSensorValue('storage_fill', st(78.2))).toBe('Заполненность 78 %');
    expect(
      formatSensorValue('dock_gate', st(1, { occupied_by_vehicle_id: 3 }), () => 'TR-03'),
    ).toBe('Ворота: открыты · TR-03');
    expect(formatSensorValue('dock_gate', st(0, { occupied_by_vehicle_id: null }))).toBe(
      'Ворота: закрыты',
    );
    expect(formatSensorValue('smoke', st(0.8, { fire: true }))).toBe('ПОЖАР');
    expect(formatSensorValue('climate', st(20, {}, 'offline'))).toBe('нет связи');
  });

  it('ranks statuses', () => {
    expect(worstStatus('ok', 'warning')).toBe('warning');
    expect(worstStatus('alarm', 'offline')).toBe('alarm');
    expect(worstStatus('offline', 'ok')).toBe('offline');
  });
});
