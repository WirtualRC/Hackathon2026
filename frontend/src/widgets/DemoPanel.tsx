import { ActionIcon, Button, Group, SegmentedControl, Stack, Text, Tooltip } from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { IconPlayerPlay, IconPlayerStop, IconX } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  runScenario,
  setSimSpeed,
  SIM_SPEEDS,
  stopScenarios,
  useScenarios,
  type SimSpeed,
} from '../api/demo';
import { useAuthStore } from '../store/auth';
import { useLiveStore } from '../store/live';
import { useUiStore } from '../store/ui';
import classes from './demoPanel.module.css';

const LIGHT = [
  { value: 'auto', label: 'Авто' },
  { value: '12', label: 'День' },
  { value: '22', label: 'Ночь' },
];

const MOCK = import.meta.env.MODE === 'mock';

function fail(err: Error) {
  notifications.show({ color: 'red', title: 'Демо', message: err.message });
}

/** The current speed as the nearest preset, from the live clock estimate. */
function nearestSpeed(rate: number): SimSpeed {
  return SIM_SPEEDS.reduce((best, s) => (Math.abs(s - rate) < Math.abs(best - rate) ? s : best));
}

/** Hidden presenter panel (Ctrl+Shift+D, admin only): scenarios, speed, day / night. */
export function DemoPanel() {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  // Dev aid for screenshots: ?demo=1 opens the panel.
  const [open, setOpen] = useState(
    () => import.meta.env.DEV && new URLSearchParams(location.search).has('demo'),
  );
  useHotkeys([['ctrl+shift+D', () => isAdmin && setOpen((o) => !o)]]);
  const queryClient = useQueryClient();
  const scenarios = useScenarios(open);
  const rate = useLiveStore((s) => s.clock.rate);
  const [speed, setSpeed] = useState<SimSpeed | null>(null);
  const hour = useUiStore((s) => s.hourOverride);
  const setHour = useUiStore((s) => s.setHourOverride);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['demo', 'scenarios'] });
  const run = useMutation({
    mutationFn: runScenario,
    onSuccess: (r) => {
      notifications.show({ color: 'teal', message: `Сценарий запущен: ${r.title}` });
      void refresh();
    },
    onError: fail,
  });
  const stop = useMutation({ mutationFn: stopScenarios, onSuccess: refresh, onError: fail });
  const changeSpeed = useMutation({
    mutationFn: setSimSpeed,
    onSuccess: (r) => setSpeed(r.speed as SimSpeed),
    onError: fail,
  });

  if (!isAdmin || !open) return null;
  const shownSpeed = speed ?? nearestSpeed(rate);

  return (
    <div className={classes.panel} data-testid="demo-panel">
      <Group justify="space-between" mb={8}>
        <Text size="sm" fw={600}>
          Демо-панель
        </Text>
        <ActionIcon size="sm" variant="subtle" color="gray" onClick={() => setOpen(false)}>
          <IconX size={14} />
        </ActionIcon>
      </Group>
      <Stack gap={6}>
        {MOCK ? (
          <Text size="xs" c="dimmed">
            Сценарии и скорость работают с бэкендом (в мок-режиме: ?speed=10).
          </Text>
        ) : (
          <>
            {(scenarios.data ?? []).map((s) => (
              <Tooltip key={s.name} label={s.description} multiline w={280} openDelay={300}>
                <Button
                  size="compact-sm"
                  variant={s.running ? 'filled' : 'light'}
                  color={s.running ? 'orange' : 'blue'}
                  className={classes.scenario}
                  leftSection={<IconPlayerPlay size={14} />}
                  loading={run.isPending && run.variables === s.name}
                  onClick={() => run.mutate(s.name)}
                >
                  {s.title}
                </Button>
              </Tooltip>
            ))}
            <Button
              size="compact-sm"
              variant="subtle"
              color="red"
              leftSection={<IconPlayerStop size={14} />}
              loading={stop.isPending}
              onClick={() => stop.mutate()}
            >
              Остановить сценарии
            </Button>
            <Text size="xs" c="dimmed" mt={4}>
              Скорость симуляции
            </Text>
            <SegmentedControl
              size="xs"
              fullWidth
              data={SIM_SPEEDS.map((s) => ({ value: String(s), label: `×${s}` }))}
              value={String(shownSpeed)}
              onChange={(v) => changeSpeed.mutate(Number(v) as SimSpeed)}
            />
          </>
        )}
        <Text size="xs" c="dimmed" mt={4}>
          Освещение
        </Text>
        <SegmentedControl
          size="xs"
          fullWidth
          data={LIGHT}
          value={hour === null ? 'auto' : String(hour)}
          onChange={(v) => setHour(v === 'auto' ? null : Number(v))}
        />
      </Stack>
    </div>
  );
}
