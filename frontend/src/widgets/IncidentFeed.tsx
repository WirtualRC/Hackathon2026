import { Group, ScrollArea, Switch, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { patchIncident } from '../api/incidents';
import type { IncidentDTO } from '../api/wsTypes';
import { playAlarm } from '../lib/sound';
import { focusIncident } from '../scene/incidentFocus';
import { useAuthStore } from '../store/auth';
import {
  canHandleIncident,
  freshCriticals,
  incidentPlace,
  relativeTime,
  sortIncidents,
} from '../store/incidents';
import { useSceneStore } from '../store/scene';
import { useSourceVersion } from '../store/source';
import { useUiStore } from '../store/ui';
import { IncidentCard } from './IncidentCard';
import classes from './incidentFeed.module.css';

type Action = { id: number; status: 'acknowledged' | 'resolved' };

/** New critical incident: sound, a notification and (if enabled) the camera flies there. */
function announce(inc: IncidentDTO) {
  playAlarm();
  notifications.show({
    color: 'red',
    title: 'Критический инцидент',
    message: inc.title,
    autoClose: 8000,
  });
  if (useUiStore.getState().autoFocusCritical) focusIncident(inc);
}

/** Right panel of the control room: open incidents of the active data source. */
export function IncidentFeed() {
  const { source } = useSourceVersion(1000);
  const role = useAuthStore((s) => s.user?.role);
  const autoFocus = useUiStore((s) => s.autoFocusCritical);
  const setAutoFocus = useUiStore((s) => s.setAutoFocusCritical);
  const scene = useSceneStore();
  const queryClient = useQueryClient();
  const seen = useRef<Set<number> | null>(null);

  const live = source.mode === 'live';
  // Security sees only security incidents (the backend enforces it for REST).
  const list = sortIncidents(source.openIncidents()).filter((i) => canHandleIncident(role, i.type));

  useEffect(() => {
    if (!live) {
      seen.current = null; // back in LIVE: do not replay alarms for what history showed
      return;
    }
    const { fresh, seen: next } = freshCriticals(seen.current, list);
    seen.current = next;
    fresh.forEach(announce);
  });

  const mutation = useMutation({
    mutationFn: ({ id, status }: Action) => patchIncident(id, { status }),
    // The WS `incident` message updates every open client; lists on other pages refetch.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['incidents'] }),
    onError: (err) =>
      notifications.show({ color: 'red', title: 'Не удалось', message: (err as Error).message }),
  });

  const now = source.now();
  return (
    <>
      <Group justify="space-between" mb={8} wrap="nowrap">
        <Text size="xs" c="dimmed">
          {list.length === 0 ? 'Открытых инцидентов нет' : `Открыто: ${list.length}`}
        </Text>
        <Switch
          size="xs"
          label="Автофокус на критических"
          checked={autoFocus}
          onChange={(e) => setAutoFocus(e.currentTarget.checked)}
        />
      </Group>
      <ScrollArea.Autosize mah="calc(100vh - 260px)" offsetScrollbars type="hover">
        <div className={classes.list} data-testid="incident-feed">
          {list.map((inc) => (
            <IncidentCard
              key={inc.id}
              incident={inc}
              place={incidentPlace(inc, scene)}
              age={relativeTime(now, inc.started_at)}
              actions={live && canHandleIncident(role, inc.type)}
              busy={mutation.isPending && mutation.variables?.id === inc.id}
              onFocus={focusIncident}
              onStatus={(i, status) => mutation.mutate({ id: i.id, status })}
            />
          ))}
        </div>
      </ScrollArea.Autosize>
    </>
  );
}
