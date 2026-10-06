import { Text, Tooltip, UnstyledButton } from '@mantine/core';
import { formatTime } from '../lib/format';
import { focusIncident } from '../scene/incidentFocus';
import type { FeedEvent } from '../store/liveState';
import { useSceneStore } from '../store/scene';
import { useSourceVersion } from '../store/source';
import { useUiStore } from '../store/ui';
import { describeEvent, type EventLine } from './eventText';
import classes from './eventTicker.module.css';

const VISIBLE = 6;

const TONE_COLOR: Record<EventLine['tone'], string | undefined> = {
  normal: undefined,
  bad: 'red.4',
  good: 'green.4',
  warn: 'yellow.4',
};

/** Repeated triggers of an open incident ("updated", still new) would flood the strip. */
function isTickerWorthy(e: FeedEvent): boolean {
  return !(e.kind === 'incident' && e.action === 'updated' && e.incident.status === 'new');
}

function focusEvent(e: FeedEvent) {
  const ui = useUiStore.getState();
  switch (e.kind) {
    case 'access':
      if (e.event.room_id !== null) ui.focusObject({ kind: 'room', id: e.event.room_id });
      else ui.focusObject({ kind: 'building', id: e.event.building_id });
      return;
    case 'checkpoint':
      if (e.event.vehicle_id !== null) ui.focusObject({ kind: 'vehicle', id: e.event.vehicle_id });
      else ui.focusObject({ kind: 'sensor', id: e.event.sensor_id });
      return;
    case 'incident':
      focusIncident(e.incident);
  }
}

/** One-line strip with the latest access, checkpoint and incident events. */
export function EventTicker() {
  const { source } = useSourceVersion(500);
  const employeesById = useSceneStore((s) => s.employeesById);
  const roomsById = useSceneStore((s) => s.roomsById);
  const buildingsById = useSceneStore((s) => s.buildingsById);
  const readerRoles = useSceneStore((s) => s.readerRoles);
  const events = source.recentEvents().filter(isTickerWorthy).slice(-VISIBLE).reverse();

  return (
    <div className={classes.ticker} data-testid="event-ticker">
      {events.length === 0 && (
        <Text size="xs" c="dimmed">
          Событий пока нет
        </Text>
      )}
      {events.map((e) => {
        const line = describeEvent(e, { employeesById, roomsById, buildingsById, readerRoles });
        // Events have no id; ts + text is unique enough for a 6-item strip.
        const key = `${e.ts}:${line.text}`;
        return (
          <Tooltip key={key} label="Показать на карте" openDelay={400}>
            <UnstyledButton className={classes.item} onClick={() => focusEvent(e)}>
              <Text span size="xs" c="dimmed" className={classes.time}>
                {formatTime(e.ts)}
              </Text>
              <Text span size="xs" c={TONE_COLOR[line.tone]} truncate>
                {line.text}
              </Text>
            </UnstyledButton>
          </Tooltip>
        );
      })}
    </div>
  );
}
