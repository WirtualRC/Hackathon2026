import type { SensorState, SensorStatus, SensorType } from '../api/wsTypes';

const MINUS = '−';

/** Number with a real minus sign and a fixed number of decimals. */
export function num(value: number, digits = 1): string {
  const s = Math.abs(value).toLocaleString('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return value < 0 && Number(s.replace(',', '.').replace(/\s/g, '')) !== 0 ? MINUS + s : s;
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/**
 * Short human-readable reading, e.g. "−19,4 °C · 62 %".
 * `vehicleCode` resolves dock-gate occupants.
 */
export function formatSensorValue(
  type: SensorType,
  state: SensorState | undefined,
  vehicleCode: (id: number) => string | undefined = () => undefined,
): string {
  if (!state || state.status === 'offline') return 'нет связи';
  const v = state.value;
  const p = state.payload;
  switch (type) {
    case 'climate': {
      const hum = typeof p.humidity === 'number' ? ` · ${num(p.humidity, 0)} %` : '';
      return v === null ? 'нет данных' : `${num(v)} °C${hum}`;
    }
    case 'storage_fill':
      return v === null ? 'нет данных' : `Заполненность ${num(v, 0)} %`;
    case 'smoke':
      if (p.fire === true) return 'ПОЖАР';
      return v === null ? 'нет данных' : `Дым ${num(v, 2)}`;
    case 'dock_gate': {
      const open = v === 1;
      const occupant =
        typeof p.occupied_by_vehicle_id === 'number'
          ? (vehicleCode(p.occupied_by_vehicle_id) ?? `#${p.occupied_by_vehicle_id}`)
          : null;
      return `Ворота: ${open ? 'открыты' : 'закрыты'}${occupant ? ` · ${occupant}` : ''}`;
    }
    case 'energy_meter': {
      const total = typeof p.total_kwh === 'number' ? ` · ${num(p.total_kwh, 0)} кВт·ч` : '';
      return v === null ? 'нет данных' : `${num(v, 0)} кВт${total}`;
    }
    case 'access_reader':
      return 'Считыватель';
    case 'lpr_camera':
      return 'Камера распознавания номеров';
    case 'gps':
      return 'GPS';
  }
}

/** "Иванов Иван Петрович" -> "Иванов И. П." */
export function shortName(full: string): string {
  const [last, first, middle] = full.split(' ');
  return [last, first && `${first[0]}.`, middle && `${middle[0]}.`].filter(Boolean).join(' ');
}

/** Severity order for "worst status" summaries. */
export const STATUS_RANK: Record<SensorStatus, number> = {
  ok: 0,
  offline: 1,
  warning: 2,
  alarm: 3,
};

export function worstStatus(a: SensorStatus, b: SensorStatus): SensorStatus {
  return STATUS_RANK[b] > STATUS_RANK[a] ? b : a;
}
