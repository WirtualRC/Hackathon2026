import { shortName } from '../lib/format';
import type { FeedEvent } from '../store/liveState';
import type { SceneIndex } from '../store/scene';

export interface EventLine {
  text: string;
  tone: 'normal' | 'bad' | 'good' | 'warn';
}

type Lookup = Pick<SceneIndex, 'employeesById' | 'roomsById' | 'buildingsById' | 'readerRoles'>;

/** One-line Russian description of a feed event (without the time). */
export function describeEvent(e: FeedEvent, scene: Lookup): EventLine {
  switch (e.kind) {
    case 'access': {
      const ev = e.event;
      const emp = scene.employeesById.get(ev.employee_id);
      const who = emp ? shortName(emp.full_name) : `карта ${ev.card_id}`;
      const room = ev.room_id !== null ? scene.roomsById.get(ev.room_id) : undefined;
      const building = scene.buildingsById.get(ev.building_id);
      const role = scene.readerRoles.get(ev.sensor_id);
      const where =
        role === 'turnstile'
          ? 'КПП'
          : room
            ? `${building?.name ?? ''} / ${room.name}`
            : (building?.name ?? `здание #${ev.building_id}`);
      const arrow = ev.direction === 'in' ? '→' : '←';
      if (!ev.granted) return { text: `✕ ${who} ${arrow} ${where} — доступ запрещён`, tone: 'bad' };
      return { text: `${who} ${arrow} ${where}`, tone: 'normal' };
    }
    case 'checkpoint': {
      const ev = e.event;
      const dir = ev.direction === 'in' ? 'Въезд' : 'Выезд';
      const plate = ev.recognized ? ev.plate : 'номер не распознан';
      return ev.allowed
        ? { text: `${dir}: ${plate} — разрешён`, tone: 'normal' }
        : { text: `${dir}: ${plate} — запрещён`, tone: 'bad' };
    }
    case 'incident': {
      const inc = e.incident;
      if (inc.status === 'resolved') return { text: `✓ Закрыт: ${inc.title}`, tone: 'good' };
      if (e.action === 'created') {
        return { text: `⚠ ${inc.title}`, tone: inc.severity === 'critical' ? 'bad' : 'warn' };
      }
      return { text: `↻ ${inc.title}`, tone: 'warn' };
    }
  }
}
