import { ActionIcon, Checkbox, Popover, Stack, Text, Tooltip } from '@mantine/core';
import { IconStack2 } from '@tabler/icons-react';
import { type LayerKey, useUiStore } from '../store/ui';

const LABELS: Record<LayerKey, string> = {
  buildings: 'Здания',
  labels: 'Подписи',
  roads: 'Дороги',
  zones: 'Зоны',
  sensors: 'Датчики',
  vehicles: 'Транспорт',
  people: 'Люди',
  tracks: 'Треки',
  heatmap: 'Тепловая карта',
};

/** Compact layer menu in the scene corner; state persists per browser. */
export function LayerToggles() {
  const layers = useUiStore((s) => s.layers);
  return (
    <div style={{ position: 'absolute', top: 0, right: 0, pointerEvents: 'auto' }}>
      <Popover position="bottom-end" withinPortal shadow="md">
        <Popover.Target>
          <Tooltip label="Слои">
            <ActionIcon size="lg" variant="default" aria-label="Слои">
              <IconStack2 size={18} />
            </ActionIcon>
          </Tooltip>
        </Popover.Target>
        <Popover.Dropdown>
          <Text size="xs" fw={700} c="dimmed" mb={6}>
            СЛОИ
          </Text>
          <Stack gap={6}>
            {(Object.keys(LABELS) as LayerKey[]).map((key) => (
              <Checkbox
                key={key}
                size="xs"
                label={LABELS[key]}
                checked={layers[key]}
                onChange={(e) => useUiStore.getState().setLayer(key, e.currentTarget.checked)}
              />
            ))}
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </div>
  );
}
